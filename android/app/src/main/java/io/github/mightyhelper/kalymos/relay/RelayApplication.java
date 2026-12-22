package io.github.mightyhelper.kalymos.relay;

import android.app.Application;
import android.util.Log;

import java.io.IOException;
import java.io.PrintWriter;
import java.io.StringWriter;

public final class RelayApplication extends Application {
    private static final String TAG = "KalymosRelay";
    private static volatile DeviceLog deviceLog;

    @Override
    public void onCreate() {
        super.onCreate();
        deviceLog = new DeviceLog(getFilesDir().toPath());
        Thread.UncaughtExceptionHandler previous = Thread.getDefaultUncaughtExceptionHandler();
        Thread.setDefaultUncaughtExceptionHandler((thread, error) -> {
            try {
                logError("Uncaught exception on " + thread.getName(), error);
            } finally {
                if (previous != null) previous.uncaughtException(thread, error);
            }
        });
        try {
            deviceLog.load();
        } catch (IOException e) {
            Log.w(TAG, "Could not read device log", e);
        }
        log("Relay app process started");
    }

    static String logText() {
        return deviceLog.recentText();
    }

    static void log(String message) {
        Log.i(TAG, message);
        append(message);
    }

    static void logError(String message, Throwable error) {
        Log.e(TAG, message, error);
        StringWriter trace = new StringWriter();
        error.printStackTrace(new PrintWriter(trace));
        append("ERROR: " + message + "\n" + trace);
    }

    private static void append(String message) {
        try {
            deviceLog.append(message);
        } catch (IOException e) {
            Log.w(TAG, "Could not write device log", e);
        }
    }
}
