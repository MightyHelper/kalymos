package io.github.mightyhelper.kalymos.relay;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class DeviceLogTest {
    @Rule public final TemporaryFolder folder = new TemporaryFolder();

    @Test
    public void reloadsRecentEntriesWithCrashTraceInOrder() throws Exception {
        Path directory = folder.getRoot().toPath();
        DeviceLog log = new DeviceLog(directory);
        log.append("Scanning");
        log.append("Uncaught exception\nIllegalStateException\n\tat Relay.run");
        String previousRun = log.recentText();
        assertTrue(previousRun.contains("Uncaught exception\n\tIllegalStateException\n\t\tat Relay.run"));
        assertTrue(previousRun.indexOf("Uncaught exception") < previousRun.indexOf("Scanning"));

        DeviceLog reopened = new DeviceLog(directory);
        reopened.load();
        assertEquals(previousRun, reopened.recentText());
        reopened.append("App process started");
        assertTrue(reopened.recentText().endsWith(previousRun));
    }

    @Test
    public void retainsOnlyTwoSizeBoundedFilesAndClipsOversizedEntries() throws Exception {
        Path directory = folder.getRoot().toPath();
        Path current = directory.resolve("relay.log");
        Path previous = directory.resolve("relay.log.1");
        DeviceLog log = new DeviceLog(directory);
        String large = "🎹".repeat(DeviceLog.ENTRY_LIMIT / 4);
        int entriesPerFile = DeviceLog.FILE_LIMIT / DeviceLog.ENTRY_LIMIT;
        for (String batch : new String[] {"oldest", "middle", "latest"}) {
            for (int i = 0; i < entriesPerFile; i++) log.append(batch + " " + large);
        }

        assertTrue(Files.size(current) <= DeviceLog.FILE_LIMIT);
        assertTrue(Files.size(previous) <= DeviceLog.FILE_LIMIT);
        String currentText = new String(Files.readAllBytes(current), StandardCharsets.UTF_8);
        String previousText = new String(Files.readAllBytes(previous), StandardCharsets.UTF_8);
        assertTrue(currentText.contains("latest "));
        assertTrue(previousText.contains("middle "));
        assertTrue(currentText.endsWith(" [truncated]\n"));
        try (var files = Files.list(directory)) {
            assertEquals(2, files.count());
        }

        DeviceLog reopened = new DeviceLog(directory);
        reopened.load();
        assertTrue(reopened.recentText().indexOf("latest ") < reopened.recentText().indexOf("middle "));
        assertTrue(reopened.recentText().contains("middle "));
        assertFalse(reopened.recentText().contains("oldest "));
    }
}
