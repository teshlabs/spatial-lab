package com.teshlabs.spatiallab;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.media.AudioFormat;
import android.media.MediaCodec;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.OpenableColumns;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.ShortBuffer;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.regex.Pattern;
import org.json.JSONException;
import org.json.JSONObject;

/**
 * Brings picked files straight into the app's storage, four at once: one reading of each, one
 * copy kept (engine/native/importer.h). The page asks by a picked file's name and size, which is
 * all it knows of it, and by the id the recording is to have.
 */
final class Imports {
    private static final Pattern ID = Pattern.compile("[A-Za-z0-9-]{1,64}");

    /** A file the person picked. */
    private static final class Picked {
        Uri uri;
        String name;
        long size;
    }

    /** An import under way or ended and not yet asked about. */
    private static final class Job {
        volatile long handle;
        volatile float done;
        volatile String result;
    }

    private final Context context;
    private final File folder;
    private final List<Picked> picked = new ArrayList<>();
    private final Map<String, Job> jobs = new ConcurrentHashMap<>();
    private final ExecutorService pool = Executors.newFixedThreadPool(4);

    Imports(Context context) {
        this.context = context;
        folder = new File(context.getFilesDir(), "stored");
        //noinspection ResultOfMethodCallIgnored
        folder.mkdirs();
    }

    File folder() {
        return folder;
    }

    /** What the file chooser last answered with. */
    void picked(Uri[] uris) {
        synchronized (picked) {
            picked.clear();
            for (Uri uri : uris == null ? new Uri[0] : uris) {
                Picked file = new Picked();
                file.uri = uri;
                if (ContentResolver.SCHEME_FILE.equals(uri.getScheme())) {
                    File here = new File(uri.getPath());
                    file.name = here.getName();
                    file.size = here.length();
                } else {
                    try (Cursor found = context.getContentResolver().query(uri,
                            new String[] {OpenableColumns.DISPLAY_NAME, OpenableColumns.SIZE}, null, null, null)) {
                        if (found == null || !found.moveToFirst()) continue;
                        file.name = found.getString(0);
                        file.size = found.getLong(1);
                    } catch (SecurityException e) {
                        continue;
                    }
                }
                picked.add(file);
            }
        }
    }

    /**
     * Starts bringing in the picked file of this name and size as recording `id`. False if there
     * is none, or it is of a kind left to the page: the page then does as the browser does.
     */
    boolean start(String name, long size, String id) {
        if (!ID.matcher(id).matches()) throw new IllegalArgumentException("not a recording");
        Picked file = null;
        synchronized (picked) {
            for (Picked p : picked) if (p.name.equals(name) && p.size == size) file = p;
        }
        if (file == null) return false;
        final Uri uri = file.uri;
        final byte[] head = head(uri);
        if (head == null) return false;
        final boolean wav = starts(head, 0, "RIFF") || starts(head, 0, "RF64") || starts(head, 0, "BW64");
        // Apple Lossless has no decoder on Android; the page has one.
        if (!wav && starts(head, 4, "ftyp") && !isAac(uri)) return false;
        Job job = new Job();
        jobs.put(id, job);
        pool.execute(() -> run(job, uri, head, wav, id));
        return true;
    }

    /** {"done": 0..1}, and once ended what was made, {"error": why} or {"web": true}. */
    String state(String id) {
        Job job = jobs.get(id);
        try {
            if (job == null) return new JSONObject().put("error", "the import was lost").toString();
            String result = job.result;
            if (result == null) {
                long handle = job.handle;
                if (handle != 0) {
                    synchronized (job) {
                        if (job.handle != 0) job.done = Math.max(job.done, Native.importProgress(job.handle));
                    }
                }
                return new JSONObject().put("done", Math.min(0.99, job.done)).toString();
            }
            jobs.remove(id);
            if (result.startsWith("{")) return new JSONObject(result).put("done", 1).toString();
            return new JSONObject().put("error", result).put("done", 1).toString();
        } catch (JSONException e) {
            throw new IllegalStateException(e);
        }
    }

    /** Deletes an imported recording and its waveform. */
    void forget(String id) {
        if (!ID.matcher(id).matches()) return;
        for (String extension : new String[] {".s16", ".s24", ".f32", ".u8"}) {
            //noinspection ResultOfMethodCallIgnored
            new File(folder, id + extension).delete();
        }
    }

    void close() {
        pool.shutdownNow();
    }

    private void run(Job job, Uri uri, byte[] head, boolean wav, String id) {
        long handle = Native.importOpen(new File(folder, id).getAbsolutePath());
        job.handle = handle;
        String result;
        try {
            if (wav) {
                try (ParcelFileDescriptor file = context.getContentResolver().openFileDescriptor(uri, "r")) {
                    result = Native.importWav(handle, file.getFd());
                }
            } else {
                result = decode(job, uri, head);
            }
        } catch (IOException | RuntimeException e) {
            result = "not a sound file the app can read (WAV, FLAC, MP3, M4A)";
        }
        synchronized (job) {
            job.handle = 0;
        }
        Native.importClose(handle);
        job.result = result;
    }

    /** A compressed file through Android's decoder for it, into the writer as it comes out. */
    private String decode(Job job, Uri uri, byte[] head) throws IOException {
        // A FLAC says how many bits it holds; what a lossy format gives back is kept as 16.
        int bits = starts(head, 0, "fLaC") ? (((head[20] & 1) << 4 | (head[21] & 255) >> 4) + 1) : 16;
        MediaExtractor from = new MediaExtractor();
        MediaCodec codec = null;
        try {
            from.setDataSource(context, uri, null);
            MediaFormat format = audioTrack(from);
            if (format == null) throw new IOException("no audio track");
            if (bits > 16) format.setInteger(MediaFormat.KEY_PCM_ENCODING, AudioFormat.ENCODING_PCM_FLOAT);
            long length = format.containsKey(MediaFormat.KEY_DURATION) ? format.getLong(MediaFormat.KEY_DURATION) : 0;
            codec = MediaCodec.createDecoderByType(format.getString(MediaFormat.KEY_MIME));
            codec.configure(format, null, null, 0);
            codec.start();
            MediaCodec.BufferInfo info = new MediaCodec.BufferInfo();
            float[] samples = new float[0];
            boolean fed = false, begun = false, floating = false;
            int channels = 0;
            long quiet = System.currentTimeMillis();
            while (true) {
                if (Thread.interrupted()) return "loading was stopped";
                if (!fed) {
                    int in = codec.dequeueInputBuffer(1000);
                    if (in >= 0) {
                        int n = from.readSampleData(codec.getInputBuffer(in), 0);
                        if (n < 0) {
                            codec.queueInputBuffer(in, 0, 0, 0, MediaCodec.BUFFER_FLAG_END_OF_STREAM);
                            fed = true;
                        } else {
                            codec.queueInputBuffer(in, 0, n, from.getSampleTime(), 0);
                            from.advance();
                        }
                    }
                }
                int out = codec.dequeueOutputBuffer(info, 1000);
                if (out < 0) {
                    if (System.currentTimeMillis() - quiet > 30000) return "Android's decoder stopped answering";
                    continue;
                }
                quiet = System.currentTimeMillis();
                if (info.size > 0) {
                    if (!begun) {
                        MediaFormat made = codec.getOutputFormat(out);
                        channels = made.getInteger(MediaFormat.KEY_CHANNEL_COUNT);
                        floating = made.containsKey(MediaFormat.KEY_PCM_ENCODING)
                                && made.getInteger(MediaFormat.KEY_PCM_ENCODING) == AudioFormat.ENCODING_PCM_FLOAT;
                        // A decoder that gives 16 bits of a 24-bit file would lose the rest; the page's keeps it.
                        if (bits > 16 && !floating) return "{\"web\":true}";
                        String refused = Native.importBegin(job.handle, made.getInteger(MediaFormat.KEY_SAMPLE_RATE), channels, bits);
                        if (!refused.isEmpty()) return refused;
                        begun = true;
                    }
                    ByteBuffer buffer = codec.getOutputBuffer(out).order(ByteOrder.nativeOrder());
                    buffer.position(info.offset).limit(info.offset + info.size);
                    int count = info.size / (floating ? 4 : 2);
                    if (samples.length < count) samples = new float[count];
                    if (floating) {
                        buffer.asFloatBuffer().get(samples, 0, count);
                    } else {
                        ShortBuffer shorts = buffer.asShortBuffer();
                        for (int i = 0; i < count; i++) samples[i] = shorts.get() / 32768f;
                    }
                    String failed = Native.importPush(job.handle, samples, count / channels);
                    if (!failed.isEmpty()) return failed;
                    if (length > 0) job.done = Math.min(1f, info.presentationTimeUs / (float) length);
                }
                codec.releaseOutputBuffer(out, false);
                if ((info.flags & MediaCodec.BUFFER_FLAG_END_OF_STREAM) != 0) break;
            }
            return begun ? Native.importFinish(job.handle) : "the file has no audio in it";
        } finally {
            if (codec != null) codec.release();
            from.release();
        }
    }

    private static MediaFormat audioTrack(MediaExtractor from) {
        for (int i = 0; i < from.getTrackCount(); i++) {
            MediaFormat format = from.getTrackFormat(i);
            String type = format.getString(MediaFormat.KEY_MIME);
            if (type != null && type.startsWith("audio/")) {
                from.selectTrack(i);
                return format;
            }
        }
        return null;
    }

    private boolean isAac(Uri uri) {
        MediaExtractor from = new MediaExtractor();
        try {
            from.setDataSource(context, uri, null);
            MediaFormat format = audioTrack(from);
            return format != null && MediaFormat.MIMETYPE_AUDIO_AAC.equals(format.getString(MediaFormat.KEY_MIME));
        } catch (IOException e) {
            return false;
        } finally {
            from.release();
        }
    }

    private byte[] head(Uri uri) {
        try (InputStream in = ContentResolver.SCHEME_FILE.equals(uri.getScheme())
                ? new FileInputStream(uri.getPath()) : context.getContentResolver().openInputStream(uri)) {
            byte[] head = new byte[42];
            for (int at = 0; at < head.length; ) {
                int n = in.read(head, at, head.length - at);
                if (n < 0) break;
                at += n;
            }
            return head;
        } catch (IOException | SecurityException e) {
            return null;
        }
    }

    private static boolean starts(byte[] head, int at, String text) {
        return new String(head, at, text.length(), StandardCharsets.ISO_8859_1).equals(text);
    }
}
