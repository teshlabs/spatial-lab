package com.teshlabs.spatiallab;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageInfo;
import android.content.pm.PackageInstaller;
import android.content.pm.PackageManager;
import android.content.pm.Signature;
import android.content.pm.SigningInfo;
import android.os.Build;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Keeps the app at the newest published build. The whole APK is replaced, so the native engine
 * updates as the screens do. A download is installed only if it is the file the site names and is
 * signed with this app's own key. Android asks the person the first time; after that the app is
 * its own installer and may update itself unasked.
 */
final class Updater {
    private static final String SITE = "https://teshlabs.github.io/spatial-lab/";
    private static final String ACTION = "com.teshlabs.spatiallab.INSTALLED";
    private static final long BETWEEN_CHECKS = 30 * 60 * 1000;

    private final Context context;
    private final Runnable found;
    private final File file;
    private long checked;
    private boolean checking;
    /** The version waiting to be installed, or empty. */
    private volatile String ready = "";

    private final BroadcastReceiver status = new BroadcastReceiver() {
        @Override
        @SuppressWarnings("deprecation")
        public void onReceive(Context c, Intent intent) {
            if (intent.getIntExtra(PackageInstaller.EXTRA_STATUS, -1) != PackageInstaller.STATUS_PENDING_USER_ACTION) return;
            Intent ask = intent.getParcelableExtra(Intent.EXTRA_INTENT);
            if (ask != null) context.startActivity(ask.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
        }
    };

    Updater(Context context, Runnable found) {
        this.context = context.getApplicationContext();
        this.found = found;
        file = new File(this.context.getCacheDir(), "update.apk");
        IntentFilter filter = new IntentFilter(ACTION);
        if (Build.VERSION.SDK_INT >= 33) this.context.registerReceiver(status, filter, Context.RECEIVER_NOT_EXPORTED);
        else this.context.registerReceiver(status, filter);
    }

    void close() {
        context.unregisterReceiver(status);
    }

    String ready() {
        return ready;
    }

    /** Looks for a newer build and fetches it, away from the screen and the audio. */
    synchronized void check() {
        long now = System.currentTimeMillis();
        if (checking || now - checked < BETWEEN_CHECKS) return;
        checking = true;
        checked = now;
        new Thread(() -> {
            try {
                fetch();
            } catch (IOException | JSONException | NoSuchAlgorithmException e) {
                // No network, or a publish half done: the next look finds it.
                android.util.Log.i("Updater", "not updated: " + e);
            } finally {
                synchronized (this) {
                    checking = false;
                }
            }
        }, "updater").start();
    }

    private void fetch() throws IOException, JSONException, NoSuchAlgorithmException {
        JSONObject newest;
        try (InputStream in = open("app.json")) {
            newest = new JSONObject(new String(in.readNBytes(4096), StandardCharsets.UTF_8));
        }
        if (newest.getLong("versionCode") <= installed().getLongVersionCode()) return;
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        try (InputStream in = open("spatial-lab.apk"); OutputStream out = new FileOutputStream(file)) {
            byte[] piece = new byte[65536];
            for (int n; (n = in.read(piece)) > 0; ) {
                digest.update(piece, 0, n);
                out.write(piece, 0, n);
            }
        }
        StringBuilder hex = new StringBuilder();
        for (byte b : digest.digest()) hex.append(String.format("%02x", b));
        if (!hex.toString().equals(newest.getString("sha256")) || !sameSigner()) {
            //noinspection ResultOfMethodCallIgnored
            file.delete();
            return;
        }
        ready = "1." + newest.getLong("versionCode");
        found.run();
    }

    private static InputStream open(String name) throws IOException {
        HttpURLConnection link = (HttpURLConnection) new URL(SITE + name).openConnection();
        link.setConnectTimeout(15000);
        link.setReadTimeout(30000);
        link.setUseCaches(false);
        if (link.getResponseCode() != 200) throw new IOException(name + ": " + link.getResponseCode());
        return link.getInputStream();
    }

    private PackageInfo installed() {
        try {
            return context.getPackageManager().getPackageInfo(context.getPackageName(), PackageManager.GET_SIGNING_CERTIFICATES);
        } catch (PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e);
        }
    }

    private static Set<Signature> signers(SigningInfo info) {
        return info == null ? new HashSet<>() : new HashSet<>(Arrays.asList(info.getApkContentsSigners()));
    }

    private boolean sameSigner() {
        PackageInfo next = context.getPackageManager().getPackageArchiveInfo(file.getPath(), PackageManager.GET_SIGNING_CERTIFICATES);
        return next != null && next.packageName.equals(context.getPackageName())
                && !signers(next.signingInfo).isEmpty() && signers(next.signingInfo).equals(signers(installed().signingInfo));
    }

    /** Whether Android will take an update from the app without asking. */
    boolean unasked() {
        if (Build.VERSION.SDK_INT < 31 || !context.getPackageManager().canRequestPackageInstalls()) return false;
        try {
            return context.getPackageName().equals(
                    context.getPackageManager().getInstallSourceInfo(context.getPackageName()).getInstallingPackageName());
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    /** Hands the download to Android, which closes the app to replace it. */
    void install() {
        if (ready.isEmpty()) return;
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        new Thread(() -> {
            try {
                int id = installer.createSession(params);
                try (PackageInstaller.Session session = installer.openSession(id)) {
                    try (InputStream in = new FileInputStream(file); OutputStream out = session.openWrite("app", 0, file.length())) {
                        in.transferTo(out);
                        session.fsync(out);
                    }
                    Intent done = new Intent(ACTION).setPackage(context.getPackageName());
                    session.commit(PendingIntent.getBroadcast(context, id, done,
                            PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)).getIntentSender());
                }
            } catch (IOException e) {
                android.util.Log.w("Updater", "not installed: " + e);
            }
        }, "installer").start();
    }
}
