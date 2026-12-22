package io.github.mightyhelper.kalymos.relay;

import android.annotation.SuppressLint;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.bluetooth.BluetoothAdapter;
import android.bluetooth.BluetoothDevice;
import android.bluetooth.BluetoothGatt;
import android.bluetooth.BluetoothGattCallback;
import android.bluetooth.BluetoothGattCharacteristic;
import android.bluetooth.BluetoothGattDescriptor;
import android.bluetooth.BluetoothGattService;
import android.bluetooth.BluetoothManager;
import android.bluetooth.BluetoothProfile;
import android.bluetooth.BluetoothStatusCodes;
import android.bluetooth.le.BluetoothLeScanner;
import android.bluetooth.le.ScanCallback;
import android.bluetooth.le.ScanRecord;
import android.bluetooth.le.ScanResult;
import android.bluetooth.le.ScanSettings;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.ParcelUuid;
import android.os.SystemClock;

import java.io.IOException;
import java.util.List;
import java.util.Locale;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.regex.Pattern;

/**
 * Foreground service: scans for the WU-BT10 (or any device advertising the BLE MIDI service), subscribes to its
 * MIDI characteristic through BluetoothGatt, and relays every MIDI message as JSON over ws://localhost:8765.
 */
@SuppressLint("MissingPermission")
public final class RelayService extends Service {
    public static final int PORT = 8765;
    public static final String ACTION_STOP = "io.github.mightyhelper.kalymos.relay.STOP";
    public static final String ACTION_TEST_NOTE = "io.github.mightyhelper.kalymos.relay.TEST_NOTE";

    static final UUID MIDI_SERVICE = UUID.fromString("03b80e5a-ede8-4b33-a751-6ce34ec4c700");
    static final UUID MIDI_CHARACTERISTIC = UUID.fromString("7772e5db-3868-4112-a1a9-f2669d106bf3");
    static final UUID CCCD = UUID.fromString("00002902-0000-1000-8000-00805f9b34fb");
    private static final Pattern WU_BT10 = Pattern.compile("wu-?bt10", Pattern.CASE_INSENSITIVE);
    private static final long SCAN_WINDOW_MS = 15000;
    private static final long RETRY_MS = 3000;
    private static final String CHANNEL = "relay";

    public interface Listener {
        void onRelayChanged();
    }

    private static volatile RelayService instance;
    private static volatile Listener listener;
    private static volatile String state = "stopped";
    private static volatile String deviceName = "";
    private static volatile String detail = "";
    private static volatile int clients;
    private static volatile int noteOns;
    private static volatile int noteOffs;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private MidiWebSocketServer server;
    private BluetoothAdapter adapter;
    private BluetoothLeScanner scanner;
    private BluetoothGatt gatt;
    private boolean scanning;
    private boolean running;
    private boolean bondRequested;
    private final AtomicBoolean receivedMidi = new AtomicBoolean();

    public static boolean isRunning() {
        return instance != null;
    }

    public static void setListener(Listener l) {
        listener = l;
    }

    public static String summary() {
        return state + (deviceName.isEmpty() ? "" : " · " + deviceName) + (detail.isEmpty() ? "" : "\n" + detail)
                + "\nBrowser clients: " + clients + " · note-on " + noteOns + " · note-off " + noteOffs;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        noteOns = noteOffs = 0;
        startInForeground();
        server = new MidiWebSocketServer(PORT, RelayService::statusJson, count -> {
            clients = count;
            log("Browser clients: " + count);
        });
        try {
            server.start();
            log("WebSocket listening on ws://localhost:" + PORT);
        } catch (IOException e) {
            RelayApplication.logError("WebSocket startup failed", e);
            setState("error", "", "Port " + PORT + " unavailable: " + e.getMessage());
        }
        BluetoothManager bm = getSystemService(BluetoothManager.class);
        adapter = bm != null ? bm.getAdapter() : null;
        running = true;
        handler.post(this::startScan);
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent != null ? intent.getAction() : null;
        if (ACTION_STOP.equals(action)) {
            stopSelf();
        } else if (ACTION_TEST_NOTE.equals(action)) {
            sendTestNote();
        }
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        handler.removeCallbacksAndMessages(null);
        stopScan();
        closeGatt();
        if (server != null) server.stop();
        instance = null;
        clients = 0;
        setState("stopped", "", "");
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void startInForeground() {
        NotificationManager nm = getSystemService(NotificationManager.class);
        nm.createNotificationChannel(new NotificationChannel(CHANNEL, "MIDI relay", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class), PendingIntent.FLAG_IMMUTABLE);
        Notification n = new Notification.Builder(this, CHANNEL)
                .setSmallIcon(R.drawable.ic_relay)
                .setContentTitle("Kalymos MIDI relay")
                .setContentText("Relaying WU-BT10 MIDI to ws://localhost:" + PORT)
                .setContentIntent(open)
                .setOngoing(true)
                .build();
        startForeground(1, n, ServiceInfo.FOREGROUND_SERVICE_TYPE_CONNECTED_DEVICE);
    }

    private void startScan() {
        if (!running || gatt != null || scanning) return;
        if (adapter == null) {
            setState("error", "", "This device has no Bluetooth adapter.");
            return;
        }
        if (!adapter.isEnabled()) {
            setState("bluetooth-off", "", "Turn Bluetooth on; retrying.");
            handler.postDelayed(this::startScan, RETRY_MS);
            return;
        }
        scanner = adapter.getBluetoothLeScanner();
        if (scanner == null) {
            setState("bluetooth-off", "", "BLE scanner unavailable; retrying.");
            handler.postDelayed(this::startScan, RETRY_MS);
            return;
        }
        ScanSettings settings = new ScanSettings.Builder().setScanMode(ScanSettings.SCAN_MODE_LOW_LATENCY).build();
        try {
            scanner.startScan(null, settings, scanCallback);
        } catch (SecurityException e) {
            RelayApplication.logError("BLE scan could not start", e);
            setState("error", "", "Bluetooth permission missing: " + e.getMessage());
            return;
        }
        scanning = true;
        setState("scanning", "", "Looking for WU-BT10 MIDI…");
        handler.postDelayed(() -> {
            if (scanning) {
                stopScan();
                setState("not-found", "", "No WU-BT10 found. Power-cycle the adapter and close Casio apps on other devices; rescanning.");
                handler.postDelayed(this::startScan, RETRY_MS);
            }
        }, SCAN_WINDOW_MS);
    }

    private void stopScan() {
        if (!scanning) return;
        scanning = false;
        try {
            scanner.stopScan(scanCallback);
        } catch (RuntimeException e) {
            RelayApplication.logError("BLE scan could not stop", e);
        }
    }

    static boolean isMidiCandidate(String name, List<ParcelUuid> services) {
        if (services != null && services.contains(new ParcelUuid(MIDI_SERVICE))) return true;
        return name != null && WU_BT10.matcher(name).find() && !name.toUpperCase(Locale.ROOT).contains("AUDIO");
    }

    private final ScanCallback scanCallback = new ScanCallback() {
        @Override
        public void onScanResult(int callbackType, ScanResult result) {
            ScanRecord record = result.getScanRecord();
            String name = record != null && record.getDeviceName() != null ? record.getDeviceName() : result.getDevice().getName();
            if (!isMidiCandidate(name, record != null ? record.getServiceUuids() : null)) return;
            handler.post(() -> {
                if (!scanning) return;
                stopScan();
                connect(result.getDevice(), name);
            });
        }

        @Override
        public void onScanFailed(int errorCode) {
            handler.post(() -> {
                scanning = false;
                setState("error", "", "BLE scan failed (code " + errorCode + "); retrying.");
                handler.postDelayed(RelayService.this::startScan, RETRY_MS);
            });
        }
    };

    private void connect(BluetoothDevice device, String name) {
        bondRequested = false;
        setState("connecting", name != null ? name : device.getAddress(), "GATT connect");
        gatt = device.connectGatt(this, false, gattCallback, BluetoothDevice.TRANSPORT_LE);
    }

    private void closeGatt() {
        if (gatt == null) return;
        try {
            gatt.disconnect();
            gatt.close();
        } catch (RuntimeException e) {
            RelayApplication.logError("GATT cleanup failed", e);
        }
        gatt = null;
    }

    private void retryLater(String why) {
        closeGatt();
        setState("disconnected", deviceName, why + "; reconnecting.");
        handler.postDelayed(this::startScan, RETRY_MS);
    }

    private final BluetoothGattCallback gattCallback = new BluetoothGattCallback() {
        @Override
        public void onConnectionStateChange(BluetoothGatt g, int status, int newState) {
            handler.post(() -> {
                if (g != gatt) return;
                if (newState == BluetoothProfile.STATE_CONNECTED) {
                    setState("connected", deviceName, "Requesting MTU");
                    g.requestConnectionPriority(BluetoothGatt.CONNECTION_PRIORITY_HIGH);
                    if (!g.requestMtu(247) && !g.discoverServices()) retryLater("Service discovery did not start");
                } else if (newState == BluetoothProfile.STATE_DISCONNECTED) {
                    retryLater("Disconnected (GATT status " + status + ")");
                }
            });
        }

        @Override
        public void onMtuChanged(BluetoothGatt g, int mtu, int status) {
            handler.post(() -> {
                if (g != gatt) return;
                log("MTU " + mtu + " (status " + status + ")");
                setState("connected", deviceName, "Discovering services");
                if (!g.discoverServices()) retryLater("Service discovery did not start");
            });
        }

        @Override
        public void onServicesDiscovered(BluetoothGatt g, int status) {
            handler.post(() -> {
                if (g != gatt) return;
                BluetoothGattService service = g.getService(MIDI_SERVICE);
                BluetoothGattCharacteristic ch = service != null ? service.getCharacteristic(MIDI_CHARACTERISTIC) : null;
                if (ch == null) {
                    retryLater("BLE MIDI service not found (status " + status + ")");
                    return;
                }
                setState("connected", deviceName, "Subscribing to MIDI notifications");
                subscribe(g, ch);
            });
        }

        @Override
        public void onDescriptorWrite(BluetoothGatt g, BluetoothGattDescriptor descriptor, int status) {
            handler.post(() -> {
                if (g != gatt) return;
                if (status == BluetoothGatt.GATT_SUCCESS) {
                    setState("streaming", deviceName, "Press a key on the piano.");
                } else if (!bondRequested) {
                    bondRequested = true;
                    log("Subscribe failed (status " + status + "); requesting bond");
                    log("BLE bond request accepted: " + g.getDevice().createBond());
                    handler.postDelayed(() -> {
                        if (g == gatt) {
                            log("BLE bond state before retry: " + g.getDevice().getBondState());
                            subscribe(g, descriptor.getCharacteristic());
                        }
                    }, RETRY_MS);
                } else {
                    retryLater("Could not subscribe to MIDI notifications (status " + status + ")");
                }
            });
        }

        @Override
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic ch, byte[] value) {
            relay(value);
        }

        @Override
        @SuppressWarnings("deprecation")
        public void onCharacteristicChanged(BluetoothGatt g, BluetoothGattCharacteristic ch) {
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.TIRAMISU) relay(ch.getValue());
        }
    };

    @SuppressWarnings("deprecation")
    private void subscribe(BluetoothGatt g, BluetoothGattCharacteristic ch) {
        g.setCharacteristicNotification(ch, true);
        BluetoothGattDescriptor d = ch.getDescriptor(CCCD);
        if (d == null) {
            setState("streaming", deviceName, "No CCCD descriptor; notifications may still arrive.");
            return;
        }
        boolean queued;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            queued = g.writeDescriptor(d, BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE) == BluetoothStatusCodes.SUCCESS;
        } else {
            d.setValue(BluetoothGattDescriptor.ENABLE_NOTIFICATION_VALUE);
            queued = g.writeDescriptor(d);
        }
        if (!queued) retryLater("Could not request MIDI notifications");
    }

    private void relay(byte[] packet) {
        long now = System.currentTimeMillis();
        for (int[] msg : BleMidiParser.parse(packet)) {
            if (receivedMidi.compareAndSet(false, true)) RelayApplication.log("First BLE MIDI message received");
            count(msg);
            server.broadcast(BleMidiParser.toJson(msg, now, false));
        }
        notifyListener();
    }

    private static void count(int[] msg) {
        int kind = msg[0] & 0xf0;
        if (kind == 0x90 && msg.length > 2 && msg[2] > 0) noteOns++;
        else if (kind == 0x80 || kind == 0x90) noteOffs++;
    }

    private void sendTestNote() {
        if (server == null) return;
        int[] on = {0x90, 60, 100};
        int[] off = {0x80, 60, 0};
        server.broadcast(BleMidiParser.toJson(on, System.currentTimeMillis(), true));
        handler.postDelayed(() -> server.broadcast(BleMidiParser.toJson(off, System.currentTimeMillis(), true)), 300);
        log("Sent test note C4 to " + server.clientCount() + " browser client(s)");
    }

    private static String statusJson() {
        return "{\"type\":\"status\",\"state\":" + quote(state) + ",\"device\":" + quote(deviceName)
                + ",\"detail\":" + quote(detail) + ",\"uptime\":" + SystemClock.elapsedRealtime() + "}";
    }

    static String quote(String s) {
        StringBuilder b = new StringBuilder("\"");
        for (char c : s.toCharArray()) {
            if (c == '"' || c == '\\') b.append('\\').append(c);
            else if (c < 0x20) b.append(String.format(Locale.ROOT, "\\u%04x", (int) c));
            else b.append(c);
        }
        return b.append('"').toString();
    }

    private void setState(String newState, String device, String newDetail) {
        state = newState;
        deviceName = device;
        detail = newDetail;
        log(newState.toUpperCase(Locale.ROOT) + (device.isEmpty() ? "" : " " + device) + (newDetail.isEmpty() ? "" : ": " + newDetail));
        if (server != null) server.broadcast(statusJson());
    }

    private static void log(String line) {
        RelayApplication.log(line);
        notifyListener();
    }

    private static void notifyListener() {
        Listener l = listener;
        if (l != null) l.onRelayChanged();
    }
}
