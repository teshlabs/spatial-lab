package com.teshlabs.spatiallab;

import android.app.ActivityManager;
import android.app.ActivityManager.RunningAppProcessInfo;
import android.app.ApplicationExitInfo;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import android.util.Log;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.PrintWriter;
import java.io.StringWriter;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;

/**
 * Why the app last closed by itself, as a file in Downloads the person can send. Android keeps
 * the reason, so this also reports closings that happened before the version that reads it.
 * Nothing leaves the phone.
 */
final class Crashes {
    private static final String TAG = "Crashes";
    private static final String KEPT = "crashes";

    private Crashes() {}

    /** Keeps what Android does not: the stack of a failure in the app's own Java code. */
    static void watch(Context context) {
        Thread.UncaughtExceptionHandler before = Thread.getDefaultUncaughtExceptionHandler();
        if (before instanceof Keeper) return;
        Thread.setDefaultUncaughtExceptionHandler(new Keeper(context.getApplicationContext(), before));
    }

    private static final class Keeper implements Thread.UncaughtExceptionHandler {
        private final Context context;
        private final Thread.UncaughtExceptionHandler before;

        Keeper(Context context, Thread.UncaughtExceptionHandler before) {
            this.context = context;
            this.before = before;
        }

        @Override
        public void uncaughtException(Thread thread, Throwable error) {
            StringWriter text = new StringWriter();
            error.printStackTrace(new PrintWriter(text));
            note(context, "Java failure on " + thread.getName() + "\n" + text);
            if (before != null) before.uncaughtException(thread, error);
        }
    }

    /** Adds to what the next report will say. */
    static void note(Context context, String text) {
        try (FileOutputStream out = new FileOutputStream(notes(context), true)) {
            out.write((System.currentTimeMillis() + " " + text + "\n").getBytes(StandardCharsets.UTF_8));
        } catch (IOException e) {
            Log.w(TAG, "not kept", e);
        }
    }

    private static File notes(Context context) {
        return new File(context.getFilesDir(), "crash-notes.txt");
    }

    /**
     * Saves a report of closings not yet reported and returns its name, or null when there is
     * nothing to report. Slow enough to be kept off the screen's thread.
     */
    static synchronized String report(Context context) {
        if (Build.VERSION.SDK_INT < 30) return null;
        SharedPreferences kept = context.getSharedPreferences(KEPT, Context.MODE_PRIVATE);
        long seen = kept.getLong("seen", 0), newest = seen;
        List<String> found = new ArrayList<>();
        ActivityManager manager = context.getSystemService(ActivityManager.class);
        for (ApplicationExitInfo exit : manager.getHistoricalProcessExitReasons(context.getPackageName(), 0, 16)) {
            if (exit.getTimestamp() <= seen || !failure(exit)) continue;
            newest = Math.max(newest, exit.getTimestamp());
            found.add(describe(exit));
        }
        File notes = notes(context);
        if (found.isEmpty() && !notes.exists()) return null;
        try {
            StringBuilder text = new StringBuilder("Spatial Lab " + version(context) + " on " + Build.MANUFACTURER + " "
                    + Build.MODEL + ", Android " + Build.VERSION.RELEASE + "\n\n");
            if (notes.exists()) text.append(new String(Files.readAllBytes(notes.toPath()), StandardCharsets.UTF_8)).append('\n');
            for (String one : found) text.append(one).append('\n');
            byte[] bytes = text.toString().getBytes(StandardCharsets.UTF_8);
            Saver saver = new Saver(new Downloads(context));
            int handle = saver.open("Spatial Lab crash report.txt", "text/plain", bytes.length);
            saver.write(handle, bytes);
            String name = saver.close(handle).name;
            kept.edit().putLong("seen", newest).apply();
            //noinspection ResultOfMethodCallIgnored
            notes.delete();
            return name;
        } catch (IOException | Saver.Failed e) {
            Log.w(TAG, "no report", e);
            return null;
        }
    }

    private static String version(Context context) {
        try {
            return context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName;
        } catch (android.content.pm.PackageManager.NameNotFoundException e) {
            return "";
        }
    }

    /** Closings the person did not ask for. */
    private static boolean failure(ApplicationExitInfo exit) {
        switch (exit.getReason()) {
            case ApplicationExitInfo.REASON_CRASH:
            case ApplicationExitInfo.REASON_CRASH_NATIVE:
            case ApplicationExitInfo.REASON_ANR:
            case ApplicationExitInfo.REASON_INITIALIZATION_FAILURE:
            case ApplicationExitInfo.REASON_EXCESSIVE_RESOURCE_USAGE:
                return true;
            case ApplicationExitInfo.REASON_LOW_MEMORY:
            case ApplicationExitInfo.REASON_SIGNALED:
                // Android clearing away an app left in the background is not a failure of it.
                return exit.getImportance() <= RunningAppProcessInfo.IMPORTANCE_VISIBLE;
            default:
                return false;
        }
    }

    private static String describe(ApplicationExitInfo exit) {
        StringBuilder text = new StringBuilder("Closed at " + new java.util.Date(exit.getTimestamp())
                + "\nreason " + exit.getReason() + ", status " + exit.getStatus() + ", importance " + exit.getImportance()
                + ", memory " + exit.getPss() / 1024 + " MB (" + exit.getRss() / 1024 + " MB resident)"
                + "\nprocess " + exit.getProcessName() + "\n" + exit.getDescription() + "\n");
        try (InputStream trace = exit.getTraceInputStream()) {
            if (trace != null) text.append(printable(trace));
        } catch (IOException e) {
            text.append("(no trace: ").append(e.getMessage()).append(")\n");
        }
        return text.toString();
    }

    /**
     * The readable runs of a trace. A native one is a protocol buffer whose names of libraries,
     * functions and signals are what is wanted.
     */
    static String printable(InputStream in) throws IOException {
        ByteArrayOutputStream all = new ByteArrayOutputStream();
        byte[] piece = new byte[1 << 16];
        for (int n; all.size() < 4 << 20 && (n = in.read(piece)) > 0; ) all.write(piece, 0, n);
        StringBuilder out = new StringBuilder(), run = new StringBuilder();
        for (byte b : all.toByteArray()) {
            if (b >= 32 && b < 127 || b == '\t') {
                run.append((char) b);
            } else {
                if (run.length() >= 4) out.append(run).append('\n');
                run.setLength(0);
            }
            if (out.length() > 200_000) break;
        }
        if (run.length() >= 4) out.append(run).append('\n');
        return out.toString();
    }
}
