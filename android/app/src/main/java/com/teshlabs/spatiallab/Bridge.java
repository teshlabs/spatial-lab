package com.teshlabs.spatiallab;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.net.Uri;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import java.util.regex.Pattern;

/**
 * What the page sees as SpatialNative; app/src/native/device.ts says what each part is for.
 * The WebView calls these on one thread of its own, which is the host's control thread.
 */
final class Bridge {
    interface Stream {
        void started();
        void stopped();
    }

    private static final Pattern ID = Pattern.compile("[A-Za-z0-9._-]{1,80}");

    private final Context context;
    private final File audio;
    private final Stream stream;
    private OutputStream saving;
    private Uri savingTo;

    /** Records sent, kept only while a test asks for them. */
    static volatile java.io.ByteArrayOutputStream log;

    private final Updater updater;

    Bridge(Context context, Stream stream, Updater updater) {
        this.updater = updater;
        this.context = context;
        this.stream = stream;
        audio = new File(context.getFilesDir(), "audio");
        //noinspection ResultOfMethodCallIgnored
        audio.mkdirs();
        Native.create(audio.getAbsolutePath());
    }

    @JavascriptInterface
    public void send(String records) {
        byte[] bytes = Base64.decode(records, Base64.DEFAULT);
        java.io.ByteArrayOutputStream kept = log;
        if (kept != null) kept.write(bytes, 0, bytes.length);
        Native.send(bytes);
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

    @JavascriptInterface
    public boolean save(String name, String type, String data, boolean first, boolean last) {
        ContentResolver files = context.getContentResolver();
        try {
            if (first) {
                ContentValues values = new ContentValues();
                values.put(MediaStore.Downloads.DISPLAY_NAME, name.replaceAll("[/\\\\\\p{Cntrl}]", "_"));
                values.put(MediaStore.Downloads.MIME_TYPE, type.isEmpty() ? "application/octet-stream" : type);
                values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
                savingTo = files.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (savingTo == null) return false;
                saving = files.openOutputStream(savingTo);
            }
            if (saving == null) return false;
            saving.write(Base64.decode(data, Base64.DEFAULT));
            if (last) {
                saving.close();
                saving = null;
            }
            return true;
        } catch (IOException | RuntimeException e) {
            saving = null;
            if (savingTo != null) files.delete(savingTo, null, null);
            return false;
        }
    }
}
