package com.teshlabs.spatiallab;

import android.app.Activity;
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
import android.net.ConnectivityManager;
import android.net.NetworkCapabilities;
import android.os.Build;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Keeps the app at the newest published build. The whole APK is replaced, so the native engine
 * updates as the screens do. A download is installed only if it is the file the site names and is
 * signed with this app's own key. Android asks the person the first time; after that the app is
 * its own installer and may update itself unasked. {@link InstallGate} says when.
 */
final class Updater {
    private static final String SITE = "https://teshlabs.github.io/spatial-lab/";
    private static final String ACTION = "com.teshlabs.spatiallab.INSTALLED";
    private static final long BETWEEN_CHECKS = 30 * 60 * 1000;

    private final Context context;
    private final Runnable changed;
    private final InstallGate gate = new InstallGate();
    /** Looking, fetching and installing take turns. */
    private final ExecutorService work = Executors.newSingleThreadExecutor(r -> new Thread(r, "updater"));

    private long checked;
    private boolean queued;
    // What the screens are told.
    private String state = "idle";
    private String message = "";
    private long available;
    private long size;
    private double done;
    private File file;
    /** The person agreed to fetch this version over mobile data. */
    private long allowed;
    /** Android's question to the person, held while the app is not on screen. */
    private Intent question;
    private Activity activity;

    private final BroadcastReceiver status = new BroadcastReceiver() {
        @Override
        @SuppressWarnings("deprecation")
        public void onReceive(Context c, Intent intent) {
            int result = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE);
            if (result == PackageInstaller.STATUS_PENDING_USER_ACTION) {
                question = intent.getParcelableExtra(Intent.EXTRA_INTENT);
                putQuestion();
            } else if (result != PackageInstaller.STATUS_SUCCESS) {
                fail(reason(result, intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE)));
                // A damaged file is fetched again rather than offered again.
                if (result == PackageInstaller.STATUS_FAILURE_INVALID) discard();
            }
        }
    };

    Updater(Activity activity, Runnable changed) {
        this.activity = activity;
        context = activity.getApplicationContext();
        this.changed = changed;
        IntentFilter filter = new IntentFilter(ACTION);
        if (Build.VERSION.SDK_INT >= 33) context.registerReceiver(status, filter, Context.RECEIVER_NOT_EXPORTED);
        else context.registerReceiver(status, filter);
    }

    void close() {
        context.unregisterReceiver(status);
        work.shutdown();
        activity = null;
    }

    /** What the screens show, as JSON. */
    synchronized String describe() {
        try {
            PackageInfo now = installed();
            return new JSONObject()
                    .put("installed", now.versionName)
                    .put("available", available > now.getLongVersionCode() ? "1." + available : "")
                    .put("size", size)
                    .put("done", done)
                    .put("state", state)
                    .put("waiting", gate.asked && gate.busy())
                    .put("message", message)
                    .toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    private void now(String state, String message) {
        synchronized (this) {
            this.state = state;
            this.message = message;
        }
        changed.run();
    }

    /** Looks for a newer build and fetches it, away from the screen and the audio. */
    synchronized void check(boolean byHand) {
        long now = System.currentTimeMillis();
        if (queued || (!byHand && now - checked < BETWEEN_CHECKS) || state.equals("installing")) return;
        queued = true;
        checked = now;
        work.execute(() -> {
            try {
                look(byHand);
            } finally {
                synchronized (this) {
                    queued = false;
                }
                maybeInstall();
            }
        });
    }

    /** The person agreed to the download on mobile data. */
    synchronized void download() {
        allowed = available;
        check(true);
    }

    private void look(boolean byHand) {
        if (network() == null) {
            if (byHand) now("failed", "No connection. Connect to the internet and check again.");
            return;
        }
        String was = state;
        if (byHand) now("checking", "");
        try {
            JSONObject newest;
            try (InputStream in = open("app.json", 0).body) {
                newest = new JSONObject(new String(in.readNBytes(4096), StandardCharsets.UTF_8));
            }
            long version = newest.getLong("versionCode");
            if (version <= installed().getLongVersionCode()) {
                Download.clear(context.getCacheDir());
                synchronized (this) {
                    available = 0;
                    gate.ready = false;
                }
                now("current", "");
                return;
            }
            synchronized (this) {
                if (version != available) gate.failed = false;
                available = version;
                size = newest.optLong("size", 0);
            }
            if (file != null && gate.ready && file.isFile() && file.getName().contains(newest.getString("sha256"))) {
                now(was.equals("failed") && !byHand ? "failed" : "ready", was.equals("failed") && !byHand ? message : "");
                return;
            }
            gate.ready = false;
            if (metered() && allowed != version) {
                now("ask", "");
                return;
            }
            done = 0;
            now("downloading", "");
            File fetched = Download.fetch(context.getCacheDir(), newest.getString("sha256"), from -> open("spatial-lab.apk", from), this::progress);
            if (!sameSigner(fetched)) {
                //noinspection ResultOfMethodCallIgnored
                fetched.delete();
                fail("The download is not signed by Spatial Lab's key, so it was thrown away.");
                return;
            }
            synchronized (this) {
                file = fetched;
                gate.ready = true;
                size = fetched.length();
            }
            now("ready", "");
        } catch (Download.Stopped e) {
            now("ask", "");
        } catch (IOException | JSONException e) {
            android.util.Log.i("Updater", "not updated: " + e);
            // Unasked looks fail quietly; the next one tries again.
            if (byHand) fail("The update could not be fetched: " + e.getMessage());
            else now("idle", "");
        }
    }

    private long told;

    private boolean progress(long bytes) {
        done = size > 0 ? Math.min(1, (double) bytes / size) : 0;
        if (bytes - told > size / 50 || bytes < told) {
            told = bytes;
            changed.run();
        }
        // The network may turn metered part way, as when Wi-Fi is left behind.
        return allowed == available || !metered();
    }

    private static Download.Answer open(String name, long from) throws IOException {
        HttpURLConnection link = (HttpURLConnection) new URL(SITE + name).openConnection();
        link.setConnectTimeout(15000);
        link.setReadTimeout(30000);
        link.setUseCaches(false);
        // Compressed on the way, a range would count different bytes from the file's.
        link.setRequestProperty("Accept-Encoding", "identity");
        if (from > 0) link.setRequestProperty("Range", "bytes=" + from + "-");
        int code = link.getResponseCode();
        if (from > 0 && code == 416) {
            link.disconnect();
            return open(name, 0);
        }
        if (code != 200 && code != 206) throw new IOException(name + ": the server answered " + code);
        return new Download.Answer(link.getInputStream(), code == 206);
    }

    private NetworkCapabilities network() {
        ConnectivityManager networks = context.getSystemService(ConnectivityManager.class);
        return networks.getNetworkCapabilities(networks.getActiveNetwork());
    }

    private boolean metered() {
        NetworkCapabilities network = network();
        return network == null || !network.hasCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED);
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

    private boolean sameSigner(File apk) {
        PackageInfo next = context.getPackageManager().getPackageArchiveInfo(apk.getPath(), PackageManager.GET_SIGNING_CERTIFICATES);
        return next != null && next.packageName.equals(context.getPackageName())
                && !signers(next.signingInfo).isEmpty() && signers(next.signingInfo).equals(signers(installed().signingInfo));
    }

    /** Whether Android will take an update from the app without asking. */
    private boolean unasked() {
        if (Build.VERSION.SDK_INT < 31 || !context.getPackageManager().canRequestPackageInstalls()) return false;
        try {
            return context.getPackageName().equals(
                    context.getPackageManager().getInstallSourceInfo(context.getPackageName()).getInstallingPackageName());
        } catch (PackageManager.NameNotFoundException e) {
            return false;
        }
    }

    // What is going on in the app, which decides when an update may go in.

    void playing(boolean playing) {
        gate.playing = playing;
        maybeInstall();
    }

    void working(boolean working) {
        gate.working = working;
        changed.run();
        maybeInstall();
    }

    void away(boolean away) {
        gate.away = away;
        maybeInstall();
    }

    void visible(boolean visible) {
        gate.visible = visible;
        if (visible) {
            putQuestion();
            check(false);
        }
        maybeInstall();
    }

    /** The person tapped Install or Try again. */
    void install() {
        synchronized (this) {
            gate.asked = true;
            gate.failed = false;
        }
        if (!gate.ready) check(true);
        changed.run();
        maybeInstall();
    }

    private synchronized void maybeInstall() {
        gate.silent = unasked();
        if (state.equals("installing") || !gate.due() || work.isShutdown()) return;
        state = "installing";
        message = "";
        work.execute(this::commit);
        changed.run();
    }

    /** Hands the download to Android, which closes the app to replace it. */
    private void commit() {
        PackageInstaller installer = context.getPackageManager().getPackageInstaller();
        PackageInstaller.SessionParams params = new PackageInstaller.SessionParams(PackageInstaller.SessionParams.MODE_FULL_INSTALL);
        params.setAppPackageName(context.getPackageName());
        if (Build.VERSION.SDK_INT >= 31) params.setRequireUserAction(PackageInstaller.SessionParams.USER_ACTION_NOT_REQUIRED);
        try {
            // A question the person left unanswered would otherwise stay behind.
            for (PackageInstaller.SessionInfo old : installer.getMySessions()) {
                try {
                    installer.abandonSession(old.getSessionId());
                } catch (SecurityException gone) {
                    // Already finished.
                }
            }
            int id = installer.createSession(params);
            try (PackageInstaller.Session session = installer.openSession(id)) {
                try (InputStream in = new FileInputStream(file); OutputStream out = session.openWrite("app", 0, file.length())) {
                    in.transferTo(out);
                    session.fsync(out);
                }
                // Copying takes a moment, in which play may have been pressed.
                if (gate.busy()) {
                    session.abandon();
                    now("ready", "");
                    return;
                }
                gate.asked = false;
                Intent done = new Intent(ACTION).setPackage(context.getPackageName());
                session.commit(PendingIntent.getBroadcast(context, id, done,
                        PendingIntent.FLAG_UPDATE_CURRENT | (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0)).getIntentSender());
            }
        } catch (IOException | RuntimeException e) {
            android.util.Log.w("Updater", "not installed: " + e);
            fail(context.getCacheDir().getUsableSpace() < 2 * file.length()
                    ? "There is not enough free space to install the update."
                    : "The update could not be installed: " + e.getMessage());
        }
    }

    /** Shows Android's own question once there is a screen to show it on. */
    private void putQuestion() {
        Activity screen = activity;
        if (question == null || screen == null || !gate.visible) return;
        Intent ask = question;
        question = null;
        screen.startActivity(ask);
    }

    private void fail(String why) {
        synchronized (this) {
            gate.failed = true;
            gate.asked = false;
        }
        now("failed", why);
    }

    private synchronized void discard() {
        gate.ready = false;
        file = null;
        Download.clear(context.getCacheDir());
    }

    static String reason(int status, String detail) {
        String why;
        switch (status) {
            case PackageInstaller.STATUS_FAILURE_ABORTED:
                why = "The installation was cancelled.";
                break;
            case PackageInstaller.STATUS_FAILURE_BLOCKED:
                why = "The phone blocked the installation. Play Protect or a device rule can do this.";
                break;
            case PackageInstaller.STATUS_FAILURE_CONFLICT:
                why = "The update conflicts with the installed app, so Android refused it.";
                break;
            case PackageInstaller.STATUS_FAILURE_INCOMPATIBLE:
                why = "This phone cannot run the new version.";
                break;
            case PackageInstaller.STATUS_FAILURE_INVALID:
                why = "Android found the downloaded file damaged. It will be fetched again.";
                break;
            case PackageInstaller.STATUS_FAILURE_STORAGE:
                why = "There is not enough free space to install the update.";
                break;
            default:
                why = "Android refused the update.";
        }
        return detail == null || detail.isEmpty() ? why : why + " (" + detail + ")";
    }
}
