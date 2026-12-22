package io.github.mightyhelper.kalymos.relay;

import java.io.BufferedReader;
import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.nio.file.StandardCopyOption;
import java.nio.file.StandardOpenOption;
import java.time.Instant;
import java.util.ArrayDeque;
import java.util.Deque;

final class DeviceLog {
    static final int FILE_LIMIT = 256 * 1024;
    static final int ENTRY_LIMIT = 8 * 1024;
    private static final int DISPLAY_LIMIT = 150;
    private final Path current;
    private final Path previous;
    private final Deque<String> recent = new ArrayDeque<>();
    private String recentText;

    DeviceLog(Path directory) {
        current = directory.resolve("relay.log");
        previous = directory.resolve("relay.log.1");
    }

    synchronized void load() throws IOException {
        recent.clear();
        recentText = null;
        read(previous);
        read(current);
    }

    private void read(Path file) throws IOException {
        if (!Files.exists(file)) return;
        try (BufferedReader reader = Files.newBufferedReader(file, StandardCharsets.UTF_8)) {
            StringBuilder entry = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) {
                if (line.startsWith("\t") && entry.length() > 0) {
                    entry.append('\n');
                } else if (entry.length() > 0) {
                    remember(entry.toString());
                    entry.setLength(0);
                }
                entry.append(line);
            }
            if (entry.length() > 0) remember(entry.toString());
        }
    }

    synchronized void append(String message) throws IOException {
        String entry = Instant.now() + "  " + message.trim().replace("\r\n", "\n").replace('\r', '\n')
                .replace("\n", "\n\t");
        byte[] bytes = entry.getBytes(StandardCharsets.UTF_8);
        if (bytes.length >= ENTRY_LIMIT) {
            String suffix = " [truncated]";
            int end = ENTRY_LIMIT - suffix.length() - 1;
            while ((bytes[end] & 0xc0) == 0x80) end--;
            entry = new String(bytes, 0, end, StandardCharsets.UTF_8) + suffix;
        }
        remember(entry);
        bytes = (entry + "\n").getBytes(StandardCharsets.UTF_8);
        if (Files.exists(current) && Files.size(current) + bytes.length > FILE_LIMIT) {
            Files.move(current, previous, StandardCopyOption.REPLACE_EXISTING);
        }
        Files.write(current, bytes, StandardOpenOption.CREATE, StandardOpenOption.APPEND);
    }

    private void remember(String entry) {
        recent.addFirst(entry);
        if (recent.size() > DISPLAY_LIMIT) recent.removeLast();
        recentText = null;
    }

    synchronized String recentText() {
        if (recentText == null) recentText = String.join("\n", recent);
        return recentText;
    }
}
