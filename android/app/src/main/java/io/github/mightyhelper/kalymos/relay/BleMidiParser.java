package io.github.mightyhelper.kalymos.relay;

import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;

/** Splits BLE MIDI packets (header, timestamp-prefixed messages, running status) into plain MIDI messages. */
public final class BleMidiParser {
    private BleMidiParser() {}

    static int dataLength(int status) {
        if (status < 0xf0) {
            int kind = status & 0xf0;
            return kind == 0xc0 || kind == 0xd0 ? 1 : 2;
        }
        switch (status) {
            case 0xf1:
            case 0xf3:
                return 1;
            case 0xf2:
                return 2;
            default:
                return 0;
        }
    }

    public static List<int[]> parse(byte[] packet) {
        int[] bytes = new int[packet.length];
        for (int i = 0; i < packet.length; i++) bytes[i] = packet[i] & 0xff;
        return parse(bytes);
    }

    public static List<int[]> parse(int[] bytes) {
        List<int[]> out = new ArrayList<>();
        if (bytes.length < 2 || (bytes[0] & 0x80) == 0) return out;
        int running = -1;
        List<Integer> sysex = null;
        int i = 1;
        while (i < bytes.length) {
            if ((bytes[i] & 0x80) != 0) {
                i++;
                if (i >= bytes.length) break;
                int b = bytes[i];
                if ((b & 0x80) != 0) {
                    i++;
                    if (b == 0xf7 && sysex != null) {
                        sysex.add(b);
                        out.add(toArray(sysex));
                        sysex = null;
                        continue;
                    }
                    if (b >= 0xf8) {
                        out.add(new int[] {b});
                        continue;
                    }
                    if (b == 0xf0) {
                        sysex = new ArrayList<>();
                        sysex.add(b);
                        continue;
                    }
                    running = b >= 0xf0 ? -1 : b;
                    int len = dataLength(b);
                    if (len == 0) {
                        out.add(new int[] {b});
                        continue;
                    }
                    addMessage(out, b, bytes, i, len);
                    i += len;
                    continue;
                }
            }
            if (sysex != null) {
                sysex.add(bytes[i++]);
                continue;
            }
            if (running < 0) {
                i++;
                continue;
            }
            int len = dataLength(running);
            addMessage(out, running, bytes, i, len);
            i += len;
        }
        return out;
    }

    private static void addMessage(List<int[]> out, int status, int[] bytes, int from, int len) {
        if (from + len > bytes.length) return;
        int[] msg = new int[len + 1];
        msg[0] = status;
        System.arraycopy(bytes, from, msg, 1, len);
        out.add(msg);
    }

    private static int[] toArray(List<Integer> list) {
        int[] a = new int[list.size()];
        for (int i = 0; i < a.length; i++) a[i] = list.get(i);
        return a;
    }

    /** JSON line sent to WebSocket clients for one MIDI message. */
    public static String toJson(int[] message, long timeMillis, boolean test) {
        return "{\"type\":\"midi\",\"data\":" + Arrays.toString(message).replace(" ", "") + ",\"time\":" + timeMillis
                + (test ? ",\"test\":true" : "") + "}";
    }
}
