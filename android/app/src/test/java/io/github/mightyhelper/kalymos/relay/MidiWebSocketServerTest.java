package io.github.mightyhelper.kalymos.relay;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.InetAddress;
import java.net.Socket;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.Test;

public class MidiWebSocketServerTest {
    @Test
    public void computesRfc6455AcceptKey() {
        assertEquals("s3pPLMBiTxaQ9kYGzzhZRbK+xOo=", MidiWebSocketServer.acceptKey("dGhlIHNhbXBsZSBub25jZQ=="));
    }

    @Test
    public void encodesShortAndMediumTextFrames() {
        byte[] small = MidiWebSocketServer.encodeTextFrame("hi");
        assertEquals((byte) 0x81, small[0]);
        assertEquals(2, small[1]);
        byte[] medium = MidiWebSocketServer.encodeTextFrame("x".repeat(300));
        assertEquals(126, medium[1]);
        assertEquals(300, ((medium[2] & 0xff) << 8) | (medium[3] & 0xff));
        assertEquals(304, medium.length);
    }

    @Test
    public void allowsOnlyKalymosAndLocalOrigins() {
        assertTrue(MidiWebSocketServer.isAllowedOrigin(null));
        assertTrue(MidiWebSocketServer.isAllowedOrigin("https://mightyhelper.github.io"));
        assertTrue(MidiWebSocketServer.isAllowedOrigin("http://localhost:8765"));
        assertTrue(MidiWebSocketServer.isAllowedOrigin("http://127.0.0.1:8000"));
        assertTrue(MidiWebSocketServer.isAllowedOrigin("http://[::1]:8765"));
        assertFalse(MidiWebSocketServer.isAllowedOrigin("https://evil.example"));
        assertFalse(MidiWebSocketServer.isAllowedOrigin("https://mightyhelper.github.io.evil.example"));
        assertFalse(MidiWebSocketServer.isAllowedOrigin("http://localhost.evil.example"));
        assertFalse(MidiWebSocketServer.isAllowedOrigin("null"));
    }

    @Test
    public void readsHeadersCaseInsensitively() {
        assertEquals("abc", MidiWebSocketServer.header("GET / HTTP/1.1\r\nSec-WebSocket-Key: abc\r\n\r\n", "sec-websocket-key"));
    }

    @Test
    public void handshakesAndBroadcastsToClients() throws Exception {
        CountDownLatch joined = new CountDownLatch(1);
        MidiWebSocketServer server = new MidiWebSocketServer(0, () -> "{\"type\":\"status\"}", n -> {
            if (n == 1) joined.countDown();
        });
        server.start();
        try (Socket s = new Socket(InetAddress.getLoopbackAddress(), server.getPort())) {
            s.setSoTimeout(5000);
            OutputStream out = s.getOutputStream();
            out.write(("GET / HTTP/1.1\r\nHost: 127.0.0.1\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                    + "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
            InputStream in = s.getInputStream();
            String head = readHead(in);
            assertTrue(head, head.startsWith("HTTP/1.1 101"));
            assertTrue(head.contains("Sec-WebSocket-Accept: s3pPLMBiTxaQ9kYGzzhZRbK+xOo="));
            assertEquals("{\"type\":\"status\"}", readText(in));
            assertTrue(joined.await(5, TimeUnit.SECONDS));
            server.broadcast("{\"type\":\"midi\",\"data\":[144,60,100]}");
            assertEquals("{\"type\":\"midi\",\"data\":[144,60,100]}", readText(in));
        } finally {
            server.stop();
        }
    }

    @Test
    public void dropsStalledClientWithoutDelayingOthers() throws Exception {
        MidiWebSocketServer server = new MidiWebSocketServer(0, () -> "{}", n -> {});
        server.start();
        try (Socket stalled = connect(server); Socket healthy = connect(server)) {
            CountDownLatch gotLast = new CountDownLatch(1);
            Thread reader = new Thread(() -> {
                try {
                    InputStream in = healthy.getInputStream();
                    while (!readText(in).equals("last")) { }
                    gotLast.countDown();
                } catch (Exception ignored) {
                }
            });
            reader.start();
            long deadline = System.currentTimeMillis() + 5000;
            while (server.clientCount() < 2 && System.currentTimeMillis() < deadline) Thread.sleep(10);
            String filler = "x".repeat(4000);
            for (int i = 0; i < MidiWebSocketServer.MAX_PENDING_FRAMES * 8 && server.clientCount() == 2; i++) {
                server.broadcast(filler);
                Thread.sleep(0, 200_000);
            }
            while (server.clientCount() > 1 && System.currentTimeMillis() < deadline) Thread.sleep(10);
            assertEquals(1, server.clientCount());
            server.broadcast("last");
            assertTrue(gotLast.await(5, TimeUnit.SECONDS));
        } finally {
            server.stop();
        }
    }

    private static Socket connect(MidiWebSocketServer server) throws Exception {
        Socket s = new Socket();
        s.setReceiveBufferSize(4096);
        s.connect(new java.net.InetSocketAddress(InetAddress.getLoopbackAddress(), server.getPort()));
        s.setSoTimeout(5000);
        s.getOutputStream().write(("GET / HTTP/1.1\r\nHost: localhost\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                + "Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==\r\nSec-WebSocket-Version: 13\r\n\r\n").getBytes(StandardCharsets.US_ASCII));
        assertTrue(readHead(s.getInputStream()).startsWith("HTTP/1.1 101"));
        return s;
    }

    @Test
    public void servesMonitorPageOverPlainHttp() throws Exception {
        MidiWebSocketServer server = new MidiWebSocketServer(0, () -> "", n -> {});
        server.start();
        try (Socket s = new Socket(InetAddress.getLoopbackAddress(), server.getPort())) {
            s.setSoTimeout(5000);
            s.getOutputStream().write("GET / HTTP/1.1\r\nHost: 127.0.0.1\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
            String response = new String(s.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
            assertTrue(response.startsWith("HTTP/1.1 200 OK"));
            assertTrue(response.contains("Kalymos <span>relay monitor</span>"));
        } finally {
            server.stop();
        }
    }

    @Test
    public void listensOnIpv4AndIpv6Loopback() throws Exception {
        MidiWebSocketServer server = new MidiWebSocketServer(0, () -> "", n -> {});
        server.start();
        try {
            for (String host : new String[] {"127.0.0.1", "::1"}) {
                if (host.equals("::1") && server.listenerCount() < 2) continue;
                try (Socket s = new Socket(InetAddress.getByName(host), server.getPort())) {
                    s.setSoTimeout(5000);
                    s.getOutputStream().write("GET / HTTP/1.1\r\nHost: localhost\r\n\r\n".getBytes(StandardCharsets.US_ASCII));
                    String response = new String(s.getInputStream().readAllBytes(), StandardCharsets.UTF_8);
                    assertTrue(host, response.startsWith("HTTP/1.1 200 OK"));
                }
            }
        } finally {
            server.stop();
        }
    }

    private static String readHead(InputStream in) throws Exception {
        ByteArrayOutputStream buf = new ByteArrayOutputStream();
        while (!buf.toString("ISO-8859-1").endsWith("\r\n\r\n")) buf.write(in.read());
        return buf.toString("ISO-8859-1");
    }

    private static String readText(InputStream in) throws Exception {
        assertEquals(0x81, in.read());
        int len = in.read();
        if (len == 126) len = (in.read() << 8) | in.read();
        byte[] payload = in.readNBytes(len);
        return new String(payload, StandardCharsets.UTF_8);
    }
}
