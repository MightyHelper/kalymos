package io.github.mightyhelper.kalymos.relay;

import android.Manifest;
import android.app.Activity;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.graphics.Typeface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import java.util.ArrayList;
import java.util.List;

public final class MainActivity extends Activity {
    private static final int GOLD = 0xffc9a96e;
    private TextView status;
    private TextView log;
    private String renderedLog;
    private Button toggle;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        int pad = dp(20);
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setPadding(pad, pad, pad, pad);
        root.setBackgroundColor(0xff0e0f12);

        TextView title = text("Kalymos MIDI relay", 24, GOLD);
        title.setTypeface(Typeface.DEFAULT_BOLD);
        root.addView(title);
        root.addView(text("Connects to the WU-BT10 over Bluetooth LE and streams MIDI to ws://localhost:" + RelayService.PORT
                + ". Keep this running, then open the Kalymos tester in Quest Browser.", 15, 0xff8b8f98));

        status = text("", 18, Color.WHITE);
        status.setPadding(0, dp(14), 0, dp(10));
        root.addView(status);

        LinearLayout buttons = new LinearLayout(this);
        buttons.setOrientation(LinearLayout.HORIZONTAL);
        toggle = button("Start relay", v -> {
            if (RelayService.isRunning()) startService(new Intent(this, RelayService.class).setAction(RelayService.ACTION_STOP));
            else startRelay();
        });
        buttons.addView(toggle);
        buttons.addView(button("Send test note", v -> {
            if (RelayService.isRunning()) startService(new Intent(this, RelayService.class).setAction(RelayService.ACTION_TEST_NOTE));
        }));
        root.addView(buttons);
        LinearLayout links = new LinearLayout(this);
        links.setOrientation(LinearLayout.HORIZONTAL);
        links.addView(button("Open monitor", v -> open("http://localhost:" + RelayService.PORT + "/")));
        links.addView(button("Open tester", v -> open("https://mightyhelper.github.io/kalymos/")));
        root.addView(links);

        TextView logTitle = text("Recent device log (newest first)", 14, GOLD);
        logTitle.setPadding(0, dp(12), 0, dp(4));
        root.addView(logTitle);
        log = text("", 13, 0xffb8bcc4);
        log.setTypeface(Typeface.MONOSPACE);
        ScrollView scroll = new ScrollView(this);
        scroll.addView(log);
        root.addView(scroll, new LinearLayout.LayoutParams(ViewGroup.LayoutParams.MATCH_PARENT, 0, 1));
        setContentView(root);

        if (savedInstanceState == null && !RelayService.isRunning()) startRelay();
    }

    @Override
    protected void onResume() {
        super.onResume();
        RelayService.setListener(() -> runOnUiThread(this::render));
        render();
    }

    @Override
    protected void onPause() {
        RelayService.setListener(null);
        super.onPause();
    }

    private void render() {
        status.setText(RelayService.summary());
        renderLog();
        toggle.setText(RelayService.isRunning() ? "Stop relay" : "Start relay");
    }

    private void renderLog() {
        String history = RelayApplication.logText();
        if (history != renderedLog) {
            log.setText(history);
            renderedLog = history;
        }
    }

    private String[] missingPermissions() {
        List<String> wanted = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            wanted.add(Manifest.permission.BLUETOOTH_SCAN);
            wanted.add(Manifest.permission.BLUETOOTH_CONNECT);
        } else {
            wanted.add(Manifest.permission.ACCESS_FINE_LOCATION);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) wanted.add(Manifest.permission.POST_NOTIFICATIONS);
        wanted.removeIf(p -> checkSelfPermission(p) == PackageManager.PERMISSION_GRANTED);
        return wanted.toArray(new String[0]);
    }

    private void startRelay() {
        String[] missing = missingPermissions();
        if (missing.length > 0) {
            requestPermissions(missing, 1);
            return;
        }
        startForegroundService(new Intent(this, RelayService.class));
        render();
    }

    @Override
    public void onRequestPermissionsResult(int requestCode, String[] permissions, int[] results) {
        super.onRequestPermissionsResult(requestCode, permissions, results);
        for (int i = 0; i < permissions.length; i++) {
            boolean optional = Manifest.permission.POST_NOTIFICATIONS.equals(permissions[i]);
            if (results[i] != PackageManager.PERMISSION_GRANTED && !optional) {
                status.setText("Bluetooth permission denied. Allow \"Nearby devices\" for Kalymos relay in Settings > Apps, then tap Start relay.");
                RelayApplication.log("Permission denied: " + permissions[i]);
                renderLog();
                return;
            }
        }
        startForegroundService(new Intent(this, RelayService.class));
        render();
    }

    private void open(String url) {
        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(url)));
    }

    private TextView text(String s, int sp, int color) {
        TextView t = new TextView(this);
        t.setText(s);
        t.setTextSize(sp);
        t.setTextColor(color);
        return t;
    }

    private Button button(String label, android.view.View.OnClickListener onClick) {
        Button b = new Button(this);
        b.setText(label);
        b.setAllCaps(false);
        b.setOnClickListener(onClick);
        LinearLayout.LayoutParams lp = new LinearLayout.LayoutParams(ViewGroup.LayoutParams.WRAP_CONTENT, ViewGroup.LayoutParams.WRAP_CONTENT);
        lp.setMarginEnd(dp(8));
        b.setLayoutParams(lp);
        return b;
    }

    private int dp(int v) {
        return Math.round(v * getResources().getDisplayMetrics().density);
    }
}
