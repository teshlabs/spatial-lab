package com.teshlabs.spatiallab;

import android.app.ActivityManager;
import android.content.ActivityNotFoundException;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.os.BatteryManager;
import android.os.Build;
import android.os.PowerManager;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import org.json.JSONArray;
import android.media.AudioManager;
import android.media.AudioDeviceInfo;
import java.io.File;
import java.util.Map;
import java.util.HashMap;
import java.io.RandomAccessFile;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * What the page sees as SpatialNative; app/src/native/device.ts says what each part is for.
 * The WebView calls these on one thread of its own, which is the host's control thread.
 */
final class Bridge {
    interface Stream {
        void started();
        void stopped();

        void awake(boolean on);

        /** Opens Android's folder picker for the backup folder. */
        void chooseFolder();

        /** A render with this title is this far along, or with '' none is being made. */
        void rendering(String title, int percent);
    }

    private static final Pattern ID = Pattern.compile("[A-Za-z0-9._-]{1,80}");

    private final Context context;
    private final File audio;
    private final Stream stream;
    private final Saver saver;

    /** Records sent, kept only while a test asks for them. */
    static volatile java.io.ByteArrayOutputStream log;

    private final Updater updater;
    private final Imports imports;

    private final Osc osc;
    private final Midi midi;

    /** Hears every MIDI device; returns why not, or an empty string. */
    @JavascriptInterface
    public String listenMidi() {
        return midi.listen();
    }

    @JavascriptInterface
    public void stopMidi() {
        midi.stop();
    }

    /** Listens for OSC on the port; returns why not, or an empty string. */
    @JavascriptInterface
    public String listenOsc(int port) {
        return osc.listen(port);
    }

    /** The wired outputs with more than two channels, as JSON: id, name and channel count. */
    @JavascriptInterface
    public boolean quiet() {
        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        return audio.getRingerMode() != AudioManager.RINGER_MODE_NORMAL || audio.isMusicActive();
    }

    @JavascriptInterface
    public String outputs() {
        AudioManager audio = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        JSONArray found = new JSONArray();
        for (AudioDeviceInfo device : audio.getDevices(AudioManager.GET_DEVICES_OUTPUTS)) {
            int type = device.getType();
            if (type != AudioDeviceInfo.TYPE_USB_DEVICE && type != AudioDeviceInfo.TYPE_USB_HEADSET
                    && type != AudioDeviceInfo.TYPE_HDMI) continue;
            int channels = 0;
            for (int count : device.getChannelCounts()) channels = Math.max(channels, count);
            for (int mask : device.getChannelIndexMasks()) channels = Math.max(channels, Integer.bitCount(mask));
            if (channels <= 2) continue;
            try {
                found.put(new JSONObject().put("id", device.getId()).put("name", String.valueOf(device.getProductName()))
                        .put("channels", channels));
            } catch (JSONException impossible) {
                throw new IllegalStateException(impossible);
            }
        }
        return found.toString();
    }

    /** Plays on that device with that many channels, or on the phone as usual for device 0. */
    @JavascriptInterface
    public int setOutput(int device, int channels) {
        return Native.output(device, channels);
    }

    @JavascriptInterface
    public void stopOsc() {
        osc.stop();
    }

    Bridge(Context context, Stream stream, Updater updater, Imports imports, Osc osc, Midi midi) {
        this.midi = midi;
        this.osc = osc;
        this.imports = imports;
        this.updater = updater;
        this.context = context;
        this.stream = stream;
        Downloads downloads = new Downloads(context);
        downloads.clearPending();
        saver = new Saver(downloads);
        // A full song's renders are hundreds of megabytes; the last visit's are of no use now.
        File[] old = renders(context).listFiles();
        if (old != null) {
            for (File file : old) {
                //noinspection ResultOfMethodCallIgnored
                file.delete();
            }
        }
        audio = new File(context.getFilesDir(), "audio");
        //noinspection ResultOfMethodCallIgnored
        audio.mkdirs();
        Native.create(audio.getAbsolutePath(), imports.folder().getAbsolutePath());
    }

    @JavascriptInterface
    public void send(String records, boolean more) {
        byte[] bytes = Base64.decode(records, Base64.DEFAULT);
        java.io.ByteArrayOutputStream kept = log;
        if (kept != null) kept.write(bytes, 0, bytes.length);
        Native.send(bytes, more);
    }

    /** Where the app's own updating stands, as JSON. */
    @JavascriptInterface
    public String update() {
        return updater.describe();
    }

    @JavascriptInterface
    public void checkUpdate() {
        updater.check(true);
    }

    @JavascriptInterface
    public void downloadUpdate() {
        updater.download();
    }

    @JavascriptInterface
    public void installUpdate() {
        updater.install();
    }

    /** Whether the page is loading, saving, rendering or recording. No update goes in meanwhile. */
    @JavascriptInterface
    public void working(boolean working) {
        updater.working(working);
    }

    @JavascriptInterface
    public String poll() {
        return Native.poll();
    }

    @JavascriptInterface
    public String recent() {
        return Base64.encodeToString(Native.recent(), Base64.NO_WRAP);
    }

    @JavascriptInterface
    public String drawn() {
        return Native.drawn();
    }

    @JavascriptInterface
    public void start() {
        stream.started();
        Native.start();
    }

    @JavascriptInterface
    public void stop() {
        Native.stop();
        stream.stopped();
    }

    /** The phone's figures for the phone check, as JSON. */
    @JavascriptInterface
    public String phone() {
        try {
            android.os.Debug.MemoryInfo own = new android.os.Debug.MemoryInfo();
            android.os.Debug.getMemoryInfo(own);
            ActivityManager.MemoryInfo system = new ActivityManager.MemoryInfo();
            context.getSystemService(ActivityManager.class).getMemoryInfo(system);
            Intent battery = context.registerReceiver(null, new IntentFilter(Intent.ACTION_BATTERY_CHANGED));
            return new JSONObject()
                    .put("model", Build.MANUFACTURER + " " + Build.MODEL)
                    .put("android", Build.VERSION.RELEASE)
                    .put("version", context.getPackageManager().getPackageInfo(context.getPackageName(), 0).versionName)
                    .put("cores", Runtime.getRuntime().availableProcessors())
                    .put("totalMb", system.totalMem >> 20)
                    .put("availableMb", system.availMem >> 20)
                    // This process only. The page runs in a process of its own, seen in availableMb.
                    .put("appMb", own.getTotalPss() >> 10)
                    .put("thermal", context.getSystemService(PowerManager.class).getCurrentThermalStatus())
                    .put("batteryC", battery == null ? -1 : battery.getIntExtra(BatteryManager.EXTRA_TEMPERATURE, -10) / 10.0)
                    .put("stream", new JSONObject(Native.stream()))
                    .toString();
        } catch (JSONException | PackageManager.NameNotFoundException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Keeps the screen on while the phone check runs. */
    @JavascriptInterface
    public void awake(boolean on) {
        stream.awake(on);
    }

    @JavascriptInterface
    public double latency() {
        return Native.latency();
    }

    private File recording(String id) {
        if (!ID.matcher(id).matches() || id.startsWith(".")) throw new IllegalArgumentException("not a recording");
        return new File(audio, id);
    }

    @JavascriptInterface
    public double has(String id) {
        File file = recording(id);
        return file.isFile() ? file.length() : -1;
    }

    @JavascriptInterface
    public void write(String id, String data, boolean first) {
        try (OutputStream out = new FileOutputStream(recording(id), !first)) {
            out.write(Base64.decode(data, Base64.DEFAULT));
        } catch (IOException e) {
            // The page finds the file short and says so.
        }
    }

    @JavascriptInterface
    public void keep(String ids) {
        Set<String> wanted = new HashSet<>(Arrays.asList(ids.split(",")));
        File[] files = audio.listFiles();
        if (files == null) return;
        for (File file : files) {
            //noinspection ResultOfMethodCallIgnored
            if (!wanted.contains(file.getName())) file.delete();
        }
    }

    // Files imported by the app itself (Imports).

    /** False when this file is the page's to convert. */
    @JavascriptInterface
    public boolean importSound(String name, double size, String id) {
        return imports.start(name, (long) size, id);
    }

    @JavascriptInterface
    public String importState(String id) {
        return imports.state(id);
    }

    @JavascriptInterface
    public void forget(String id) {
        imports.forget(id);
    }

    @JavascriptInterface
    public double freeBytes() {
        return context.getFilesDir().getUsableSpace();
    }

    /**
     * For the phone check, whose song is made in the page: writes a piece of one of its files, so
     * that the app's own import has something to read.
     */
    @JavascriptInterface
    public void offer(String name, String data, boolean first) {
        File folder = new File(context.getCacheDir(), "check");
        //noinspection ResultOfMethodCallIgnored
        folder.mkdirs();
        try (OutputStream out = new FileOutputStream(new File(folder, new File(name).getName()), !first)) {
            out.write(Base64.decode(data, Base64.DEFAULT));
        } catch (IOException e) {
            // The import finds the file short and says so.
        }
    }

    /** Puts the offered files where picked ones are looked for; false clears and deletes them. */
    @JavascriptInterface
    public void offered(boolean on) {
        File folder = new File(context.getCacheDir(), "check");
        File[] files = folder.listFiles();
        Uri[] uris = new Uri[on && files != null ? files.length : 0];
        for (int i = 0; i < uris.length; i++) uris[i] = Uri.fromFile(files[i]);
        imports.picked(uris);
        if (!on && files != null) {
            //noinspection ResultOfMethodCallIgnored
            for (File file : files) file.delete();
        }
    }

    @JavascriptInterface
    public void rendering(String title, int percent) {
        stream.rendering(title, percent);
    }

    // Renders made by the app's own engine: the page hands over the song as records, the file
    // is written under renders/ and read back from there.

    static File renders(Context context) {
        File folder = new File(context.getCacheDir(), "renders");
        //noinspection ResultOfMethodCallIgnored
        folder.mkdirs();
        return folder;
    }

    @JavascriptInterface
    public double renderNew() {
        return Native.renderNew(audio.getAbsolutePath(), imports.folder().getAbsolutePath());
    }

    @JavascriptInterface
    public void renderSend(double handle, String records, boolean more) {
        Native.renderSend((long) handle, Base64.decode(records, Base64.DEFAULT), more);
    }

    /** With a name, renders/&lt;name&gt;.wav is written; with '' the song is only measured. */
    @JavascriptInterface
    public void renderStart(double handle, double frames, String name) {
        if (!name.isEmpty() && !name.matches("[a-z]{1,16}")) return;
        String path = name.isEmpty() ? "" : new File(renders(context), name + ".wav").getAbsolutePath();
        Native.renderStart((long) handle, (long) frames, path);
    }

    /** One pass of a render for speakers or of objects; see render.h for `spec`. */
    @JavascriptInterface
    public boolean renderSurround(double handle, double frames, String spec, double gain, String head, String tail, String name) {
        if (!name.isEmpty() && !name.matches("[a-z]{1,16}")) return false;
        String path = name.isEmpty() ? "" : new File(renders(context), name + ".wav").getAbsolutePath();
        return Native.renderSurround((long) handle, (long) frames, spec, gain,
                Base64.decode(head, Base64.DEFAULT), Base64.decode(tail, Base64.DEFAULT), path);
    }

    @JavascriptInterface
    public String renderPoll(double handle) {
        return Native.renderPoll((long) handle);
    }

    @JavascriptInterface
    public void renderClose(double handle) {
        Native.renderClose((long) handle);
    }

    // Backups into the folder the person chose.

    private Saver backups;
    private Documents backupTree;

    private Documents tree() {
        String uri = context.getSharedPreferences("backup", Context.MODE_PRIVATE).getString("folder", "");
        return uri.isEmpty() ? null : new Documents(context, Uri.parse(uri));
    }

    @JavascriptInterface
    public String backupFolder() {
        Documents chosen = tree();
        String name = chosen == null ? null : chosen.name();
        return name == null ? "" : name;
    }

    @JavascriptInterface
    public void chooseBackupFolder() {
        stream.chooseFolder();
    }

    @JavascriptInterface
    public synchronized String backupOpen(String name, String type, double bytes) {
        if (backups != null) backups.cancelAll();
        backupTree = tree();
        if (backupTree == null) return answer("error", "No backup folder is chosen.");
        backups = new Saver(new Folder(backupTree));
        try {
            return answer("handle", backups.open(name, type, (long) bytes));
        } catch (Saver.Failed e) {
            return answer("error", e.getMessage());
        }
    }

    @JavascriptInterface
    public synchronized String backupWrite(int handle, String data) {
        try {
            backups.write(handle, Base64.decode(data, Base64.DEFAULT));
            return "{}";
        } catch (Saver.Failed e) {
            return answer("error", e.getMessage());
        }
    }

    @JavascriptInterface
    public synchronized String backupClose(int handle) {
        try {
            Saver.Saved saved = backups.close(handle);
            return new JSONObject().put("name", saved.name).put("address", saved.address).toString();
        } catch (Saver.Failed e) {
            return answer("error", e.getMessage());
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    @JavascriptInterface
    public synchronized void backupCancel(int handle) {
        if (backups != null) backups.cancel(handle);
    }

    // Saving to Downloads. Each call answers with JSON, holding "error" in words when it failed.

    @JavascriptInterface
    public String saveOpen(String name, String type, double bytes) {
        try {
            return answer("handle", saver.open(name, type, (long) bytes));
        } catch (Saver.Failed e) {
            return answer("error", e.getMessage());
        }
    }

    @JavascriptInterface
    public String saveWrite(int handle, String data) {
        try {
            saver.write(handle, Base64.decode(data, Base64.DEFAULT));
            return "{}";
        } catch (Saver.Failed e) {
            return answer("error", e.getMessage());
        }
    }

    @JavascriptInterface
    public String saveClose(int handle) {
        forgetSource(handle);
        try {
            Saver.Saved saved = saver.close(handle);
            return new JSONObject().put("name", saved.name).put("address", saved.address).toString();
        } catch (Saver.Failed e) {
            return answer("error", e.getMessage());
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    @JavascriptInterface
    public void saveCancel(int handle) {
        forgetSource(handle);
        saver.cancel(handle);
    }

    // A render is copied to Downloads from where the engine left it. The page only paces it.

    /** The open render behind each save that reads one, so that a new render cannot cut it short. */
    private final Map<Integer, RandomAccessFile> sources = new HashMap<>();

    @JavascriptInterface
    public double renderedSize(String name) {
        return name.matches("[a-z]{1,16}") ? new File(renders(context), name + ".wav").length() : 0;
    }

    @JavascriptInterface
    public synchronized String saveRendered(int handle, String name, double at, int bytes) {
        try {
            if (!name.matches("[a-z]{1,16}") || bytes <= 0 || bytes > 8 << 20) return answer("error", "No such render.");
            RandomAccessFile source = sources.get(handle);
            if (source == null) {
                source = new RandomAccessFile(new File(renders(context), name + ".wav"), "r");
                sources.put(handle, source);
            }
            byte[] piece = new byte[bytes];
            source.seek((long) at);
            source.readFully(piece);
            saver.write(handle, piece);
            return "{}";
        } catch (IOException e) {
            saveCancel(handle);
            return answer("error", "The render could not be read back: " + e.getMessage());
        } catch (Saver.Failed e) {
            forgetSource(handle);
            return answer("error", e.getMessage());
        }
    }

    private synchronized void forgetSource(int handle) {
        RandomAccessFile source = sources.remove(handle);
        if (source == null) return;
        try {
            source.close();
        } catch (IOException ignored) {
            // Only read from.
        }
    }

    /** Opens or shares a saved file. The answer is empty, or why it could not be done. */
    @JavascriptInterface
    public String openSaved(String address) {
        return handOver(address, false);
    }

    @JavascriptInterface
    public String shareSaved(String address) {
        return handOver(address, true);
    }

    private String handOver(String address, boolean share) {
        Uri file = Uri.parse(address);
        if (!"content".equals(file.getScheme()) || !MediaStore.AUTHORITY.equals(file.getAuthority())) return "That is not a saved file.";
        String type = context.getContentResolver().getType(file);
        if (type == null) return "The file is no longer in Downloads.";
        Intent intent = share
                ? Intent.createChooser(new Intent(Intent.ACTION_SEND).setType(type).putExtra(Intent.EXTRA_STREAM, file)
                        .addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION), "Share")
                : new Intent(Intent.ACTION_VIEW).setDataAndType(file, type).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        // An update waits while the file is in another app's hands.
        updater.away(true);
        try {
            context.startActivity(intent);
            return "";
        } catch (ActivityNotFoundException e) {
            updater.away(false);
            return "No app on this phone opens this kind of file. It is in Downloads.";
        }
    }

    private static String answer(String key, Object value) {
        try {
            return new JSONObject().put(key, value).toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }
}
