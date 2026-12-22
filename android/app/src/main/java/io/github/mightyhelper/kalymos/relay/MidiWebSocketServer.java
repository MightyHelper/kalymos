package io.github.mightyhelper.kalymos.relay;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.ServerSocket;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Base64;
import java.util.List;
import java.util.Locale;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.BlockingQueue;
import java.util.concurrent.CopyOnWriteArrayList;
import java.util.function.Supplier;

/**
 * Minimal loopback WebSocket server (RFC 6455, text frames only) that broadcasts JSON lines to every client.
 * Plain HTTP requests get a small monitor page that connects back to the same server.
 */
public final class MidiWebSocketServer {
    private static final String GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

    public interface Listener {
        void onClientsChanged(int count);
    }

    private static final int HANDSHAKE_TIMEOUT_MS = 5000;
    /** Frames a client may fall behind by before it is dropped, so a stalled tab cannot grow memory. */
    static final int MAX_PENDING_FRAMES = 512;

    private final int port;
    private final Supplier<String> greeting;
    private final Listener listener;
    private final List<Client> clients = new CopyOnWriteArrayList<>();
    private final List<ServerSocket> servers = new CopyOnWriteArrayList<>();
    private volatile boolean running;

    public MidiWebSocketServer(int port, Supplier<String> greeting, Listener listener) {
        this.port = port;
        this.greeting = greeting;
        this.listener = listener;
    }

    /** Listens on both 127.0.0.1 and ::1: Android may resolve the default loopback to ::1 only. */
    public void start() throws IOException {
        running = true;
        ServerSocket v4 = new ServerSocket(port, 16, InetAddress.getByAddress("localhost", new byte[] {127, 0, 0, 1}));
        listen(v4);
        try {
            byte[] v6 = new byte[16];
            v6[15] = 1;
            listen(new ServerSocket(v4.getLocalPort(), 16, InetAddress.getByAddress("localhost", v6)));
        } catch (IOException noIpv6) {
            // IPv4 loopback alone is enough; localhost falls back to it.
        }
    }

    private void listen(ServerSocket server) {
        servers.add(server);
        Thread t = new Thread(() -> acceptLoop(server), "ws-accept");
        t.setDaemon(true);
        t.start();
    }

    public int getPort() {
        return servers.isEmpty() ? port : servers.get(0).getLocalPort();
    }

    int listenerCount() {
        return servers.size();
    }

    public int clientCount() {
        return clients.size();
    }

    public void stop() {
        running = false;
        for (ServerSocket server : servers) {
            try {
                server.close();
            } catch (IOException ignored) {
            }
        }
        servers.clear();
        for (Client c : clients) c.close();
        clients.clear();
    }

    /** Queues a text frame for every client without blocking; safe to call from any thread, including Android's main thread. */
    public void broadcast(String text) {
        byte[] frame = encodeTextFrame(text);
        for (Client c : clients) {
            if (!c.pending.offer(frame)) remove(c);
        }
    }

    private void acceptLoop(ServerSocket server) {
        while (running && !server.isClosed()) {
            try {
                Socket s = server.accept();
                Thread t = new Thread(() -> handle(s), "ws-client");
                t.setDaemon(true);
                t.start();
            } catch (IOException e) {
                return;
            }
        }
    }

    private void handle(Socket socket) {
        Client client = null;
        try {
            socket.setTcpNoDelay(true);
            socket.setSoTimeout(HANDSHAKE_TIMEOUT_MS);
            InputStream in = socket.getInputStream();
            OutputStream out = socket.getOutputStream();
            String request = readHead(in);
            if (request == null) {
                socket.close();
                return;
            }
            String key = header(request, "sec-websocket-key");
            if (key == null) {
                writeHttp(out, request.startsWith("GET / ") || request.startsWith("GET /index.html ")
                        ? MonitorPage.HTML : null);
                socket.close();
                return;
            }
            if (!isAllowedOrigin(header(request, "origin"))) {
                out.write("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n"
                        .getBytes(StandardCharsets.US_ASCII));
                out.flush();
                socket.close();
                return;
            }
            out.write(("HTTP/1.1 101 Switching Protocols\r\n"
                    + "Upgrade: websocket\r\nConnection: Upgrade\r\n"
                    + "Sec-WebSocket-Accept: " + acceptKey(key) + "\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            out.flush();
            socket.setSoTimeout(0);
            client = new Client(socket, out);
            client.pending.offer(encodeTextFrame(greeting.get()));
            Client c = client;
            Thread writer = new Thread(() -> {
                if (!c.drain()) remove(c);
            }, "ws-writer");
            writer.setDaemon(true);
            writer.start();
            clients.add(client);
            listener.onClientsChanged(clients.size());
            readFrames(in, client);
        } catch (IOException ignored) {
            // Client went away; cleanup below.
        }
        if (client != null) {
            remove(client);
            client.close();
        }
        try {
            socket.close();
        } catch (IOException ignored) {
        }
    }

    private void remove(Client c) {
        if (clients.remove(c)) {
            c.close();
            listener.onClientsChanged(clients.size());
        }
    }

    private static void readFrames(InputStream in, Client client) throws IOException {
        while (true) {
            int b0 = in.read();
            int b1 = in.read();
            if (b0 < 0 || b1 < 0) return;
            int opcode = b0 & 0x0f;
            long len = b1 & 0x7f;
            if (len == 126) len = (readByte(in) << 8) | readByte(in);
            else if (len == 127) {
                len = 0;
                for (int i = 0; i < 8; i++) len = (len << 8) | readByte(in);
            }
            byte[] mask = new byte[4];
            boolean masked = (b1 & 0x80) != 0;
            if (masked) readFully(in, mask);
            if (len < 0 || len > 1 << 20) return;
            byte[] payload = new byte[(int) len];
            readFully(in, payload);
            if (masked) for (int i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
            if (opcode == 0x8) {
                client.send(new byte[] {(byte) 0x88, 0});
                return;
            }
            if (opcode == 0x9) client.send(encodeFrame(0xA, payload));
        }
    }

    private static int readByte(InputStream in) throws IOException {
        int b = in.read();
        if (b < 0) throw new IOException("EOF");
        return b;
    }

    private static void readFully(InputStream in, byte[] buf) throws IOException {
        int off = 0;
        while (off < buf.length) {
            int n = in.read(buf, off, buf.length - off);
            if (n < 0) throw new IOException("EOF");
            off += n;
        }
    }

    private static String readHead(InputStream in) throws IOException {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        int last4 = 0;
        while (buf.size() < 16384) {
            int b = in.read();
            if (b < 0) return null;
            buf.write(b);
            last4 = (last4 << 8) | b;
            if (last4 == 0x0d0a0d0a) return buf.toString("ISO-8859-1");
        }
        return null;
    }

    static String header(String request, String name) {
        for (String line : request.split("\r\n")) {
            int colon = line.indexOf(':');
            if (colon > 0 && line.substring(0, colon).trim().toLowerCase(Locale.ROOT).equals(name)) {
                return line.substring(colon + 1).trim();
            }
        }
        return null;
    }

    /** Browsers always send Origin: only the Kalymos page and local pages (monitor, dev server) may subscribe. */
    static boolean isAllowedOrigin(String origin) {
        if (origin == null) return true;
        if (origin.equals("https://mightyhelper.github.io")) return true;
        return origin.matches("https?://(localhost|127\\.0\\.0\\.1|\\[::1\\])(:\\d+)?");
    }

    static String acceptKey(String key) {
        try {
            byte[] sha1 = MessageDigest.getInstance("SHA-1").digest((key + GUID).getBytes(StandardCharsets.US_ASCII));
            return Base64.getEncoder().encodeToString(sha1);
        } catch (NoSuchAlgorithmException e) {
            throw new IllegalStateException(e);
        }
    }

    static byte[] encodeTextFrame(String text) {
        return encodeFrame(0x1, text.getBytes(StandardCharsets.UTF_8));
    }

    static byte[] encodeFrame(int opcode, byte[] payload) {
        int len = payload.length;
        int headerLen = len < 126 ? 2 : len < 65536 ? 4 : 10;
        byte[] frame = new byte[headerLen + len];
        frame[0] = (byte) (0x80 | opcode);
        if (len < 126) {
            frame[1] = (byte) len;
        } else if (len < 65536) {
            frame[1] = 126;
            frame[2] = (byte) (len >> 8);
            frame[3] = (byte) len;
        } else {
            frame[1] = 127;
            for (int i = 0; i < 8; i++) frame[2 + i] = (byte) (i < 4 ? 0 : len >> (8 * (7 - i)));
        }
        System.arraycopy(payload, 0, frame, headerLen, len);
        return frame;
    }

    private static void writeHttp(OutputStream out, String html) throws IOException {
        String status = html != null ? "200 OK" : "404 Not Found";
        byte[] body = (html != null ? html : "Not found").getBytes(StandardCharsets.UTF_8);
        out.write(("HTTP/1.1 " + status + "\r\nContent-Type: " + (html != null ? "text/html" : "text/plain")
                + "; charset=utf-8\r\nContent-Length: " + body.length + "\r\nCache-Control: no-store\r\nConnection: close\r\n\r\n")
                .getBytes(StandardCharsets.US_ASCII));
        out.write(body);
        out.flush();
    }

    private static final class Client {
        final Socket socket;
        final OutputStream out;

        Client(Socket socket, OutputStream out) {
            this.socket = socket;
            this.out = out;
        }

        final BlockingQueue<byte[]> pending = new ArrayBlockingQueue<>(MAX_PENDING_FRAMES);
        private volatile boolean closed;

        /** Writes queued frames until the socket fails or the client is closed. */
        boolean drain() {
            try {
                while (true) {
                    byte[] frame = pending.take();
                    if (closed) return true;
                    if (!send(frame)) return false;
                }
            } catch (InterruptedException ignored) {
            }
            return true;
        }

        synchronized boolean send(byte[] frame) {
            try {
                out.write(frame);
                out.flush();
                return true;
            } catch (IOException e) {
                return false;
            }
        }

        void close() {
            closed = true;
            pending.clear();
            pending.offer(new byte[0]);
            try {
                socket.close();
            } catch (IOException ignored) {
            }
        }
    }
}
