package io.github.mightyhelper.kalymos.relay;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;

import java.util.List;
import org.junit.Test;

public class BleMidiParserTest {
    private static void assertMessages(int[] packet, int[]... expected) {
        List<int[]> actual = BleMidiParser.parse(packet);
        assertEquals(expected.length, actual.size());
        for (int i = 0; i < expected.length; i++) assertArrayEquals(expected[i], actual.get(i));
    }

    @Test
    public void parsesSingleTimestampedNoteOn() {
        assertMessages(new int[] {0x80, 0x80, 0x90, 60, 100}, new int[] {0x90, 60, 100});
    }

    @Test
    public void parsesRunningStatusWithAndWithoutTimestamps() {
        assertMessages(new int[] {0x80, 0x81, 0x90, 60, 100, 64, 90, 0x82, 67, 0},
                new int[] {0x90, 60, 100}, new int[] {0x90, 64, 90}, new int[] {0x90, 67, 0});
    }

    @Test
    public void parsesSeveralStatusesAndRealTimeBytes() {
        assertMessages(new int[] {0xa5, 0x80, 0x90, 60, 100, 0x81, 0xfe, 0x82, 0x80, 60, 64, 0x83, 0xb0, 64, 127, 0x84, 0xc0, 5},
                new int[] {0x90, 60, 100}, new int[] {0xfe}, new int[] {0x80, 60, 64}, new int[] {0xb0, 64, 127}, new int[] {0xc0, 5});
    }

    @Test
    public void collectsSysex() {
        assertMessages(new int[] {0x80, 0x80, 0xf0, 0x44, 0x01, 0x81, 0xf7}, new int[] {0xf0, 0x44, 0x01, 0xf7});
    }

    @Test
    public void ignoresMalformedPackets() {
        assertMessages(new int[] {});
        assertMessages(new int[] {0x80});
        assertMessages(new int[] {0x10, 0x80, 0x90, 60, 100});
        assertMessages(new int[] {0x80, 0x80, 0x90, 60});
    }

    @Test
    public void acceptsSignedBytes() {
        List<int[]> out = BleMidiParser.parse(new byte[] {(byte) 0x80, (byte) 0x80, (byte) 0x90, 60, 100});
        assertArrayEquals(new int[] {0x90, 60, 100}, out.get(0));
    }

    @Test
    public void formatsJson() {
        assertEquals("{\"type\":\"midi\",\"data\":[144,60,100],\"time\":5}", BleMidiParser.toJson(new int[] {0x90, 60, 100}, 5, false));
        assertEquals("{\"type\":\"midi\",\"data\":[128,60,0],\"time\":7,\"test\":true}", BleMidiParser.toJson(new int[] {0x80, 60, 0}, 7, true));
    }
}
