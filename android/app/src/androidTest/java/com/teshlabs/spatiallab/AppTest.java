package com.teshlabs.spatiallab;

import static org.junit.Assert.assertTrue;

import android.content.ContentUris;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Log;
import androidx.test.core.app.ActivityScenario;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** What the tests in the emulator share: driving the page inside the app. */
abstract class AppTest {
    ActivityScenario<MainActivity> app;

    /** Two stems, made in the page and handed to the Choose stems button as picked files are. */
    static final String IMPORT = "(() => {"
            + "const wav = (channels, hz) => { const n = 5 * 48000, b = new DataView(new ArrayBuffer(44 + n * channels * 3));"
            + " const text = (at, s) => { for (let i = 0; i < s.length; i++) b.setUint8(at + i, s.charCodeAt(i)); };"
            + " text(0, 'RIFF'); b.setUint32(4, 36 + n * channels * 3, true); text(8, 'WAVEfmt '); b.setUint32(16, 16, true);"
            + " b.setUint16(20, 1, true); b.setUint16(22, channels, true); b.setUint32(24, 48000, true);"
            + " b.setUint32(28, 48000 * channels * 3, true); b.setUint16(32, channels * 3, true); b.setUint16(34, 24, true);"
            + " text(36, 'data'); b.setUint32(40, n * channels * 3, true);"
            + " for (let i = 0, at = 44; i < n; i++) for (let c = 0; c < channels; c++, at += 3) {"
            + "  const v = Math.round(2000000 * Math.sin(2 * Math.PI * hz * (c + 1) * i / 48000) * (i % 24000 < 12000 ? 1 : 0.2));"
            + "  b.setUint8(at, v & 255); b.setUint8(at + 1, v >> 8 & 255); b.setUint8(at + 2, v >> 16 & 255); }"
            + " return b.buffer; };"
            + "const picked = new DataTransfer();"
            + "picked.items.add(new File([wav(1, 220)], 'kept bass.wav', { type: 'audio/wav' }));"
            + "picked.items.add(new File([wav(2, 440)], 'kept keys.wav', { type: 'audio/wav' }));"
            + "const input = document.querySelector('[data-testid=new-song]');"
            + "input.files = picked.files; input.dispatchEvent(new Event('change', { bubbles: true })); })()";

    static boolean sent(byte[] records, int operation) {
        ByteBuffer in = ByteBuffer.wrap(records).order(ByteOrder.LITTLE_ENDIAN);
        for (int at = 0; at + 8 <= records.length; at += 8 + in.getInt(at + 4)) {
            if (in.getInt(at) == operation) return true;
        }
        return false;
    }

    /** How much of the records is whole ones. */
    private static int whole(byte[] records) {
        ByteBuffer in = ByteBuffer.wrap(records).order(ByteOrder.LITTLE_ENDIAN);
        int whole = 0;
        while (whole + 8 <= records.length && in.getInt(whole + 4) <= records.length - whole - 8) {
            whole += 8 + in.getInt(whole + 4);
        }
        return whole;
    }

    /**
     * The log once the page has stopped sending. A large send, such as a song's movement, goes in
     * pieces over many seconds; a copy taken between two of them lacks the settings still to come
     * and ends in half a record.
     */
    static byte[] settled() throws InterruptedException {
        long end = System.currentTimeMillis() + 240_000;
        while (true) {
            int size = Bridge.log.size();
            Thread.sleep(5000);
            // Small sends may go on; nothing of any size may still be arriving.
            if (Bridge.log.size() - size < 1 << 16) {
                byte[] records = Bridge.log.toByteArray();
                if (whole(records) == records.length) return records;
            }
            assertTrue("the song was still being sent to the engine", System.currentTimeMillis() < end);
        }
    }

    /** The records with `operation`, which takes nothing, added at the end. */
    static byte[] then(byte[] records, int operation) {
        byte[] out = Arrays.copyOf(records, records.length + 8);
        ByteBuffer.wrap(out, records.length, 8).order(ByteOrder.LITTLE_ENDIAN).putInt(operation).putInt(0);
        return out;
    }

    static void stage(String reached) {
        Log.i("DemoTest", reached);
    }

    String js(String script) throws InterruptedException {
        CountDownLatch done = new CountDownLatch(1);
        String[] result = new String[1];
        app.onActivity(activity -> activity.web.evaluateJavascript(script, value -> {
            result[0] = value;
            done.countDown();
        }));
        assertTrue("the page did not answer", done.await(60, TimeUnit.SECONDS));
        return result[0];
    }

    void until(String condition, int seconds) throws InterruptedException {
        long end = System.currentTimeMillis() + seconds * 1000L;
        while (!"true".equals(js("(() => { try { return !!(" + condition + "); } catch { return false; } })()"))) {
            if (System.currentTimeMillis() > end) {
                throw new AssertionError("waited for " + condition + "; the page reads " + js("document.body.innerText.slice(0, 600)"));
            }
            Thread.sleep(500);
        }
    }

    /** Waits for the element whose text starts so, and clicks it. */
    void click(String text, String tag) throws InterruptedException {
        String find = "[...document.querySelectorAll('" + tag + "')].find(b => !b.disabled && b.textContent.trim().startsWith('" + text + "'))";
        until(find, 120);
        js(find + ".click()");
    }

    /** The same for a button known by its label. */
    void clickNamed(String label) throws InterruptedException {
        String find = "document.querySelector('button[aria-label=\\\"" + label + "\\\"]:not([disabled])')";
        until(find, 120);
        js(find + ".click()");
    }

    /** The bytes of the file in Downloads whose name ends so, once it is whole. */
    byte[] download(String ending, int seconds) throws InterruptedException, IOException {
        Uri uri = ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, saved(ending, seconds)[0]);
        try (InputStream in = InstrumentationRegistry.getInstrumentation().getTargetContext().getContentResolver().openInputStream(uri)) {
            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
            byte[] piece = new byte[65536];
            for (int n; (n = in.read(piece)) > 0; ) bytes.write(piece, 0, n);
            return bytes.toByteArray();
        }
    }

    /** The id and size of the saved file, once it has stopped growing. */
    long[] saved(String ending, int seconds) throws InterruptedException {
        long end = System.currentTimeMillis() + seconds * 1000L;
        android.content.ContentResolver files = InstrumentationRegistry.getInstrumentation().getTargetContext().getContentResolver();
        long last = -1, told = System.currentTimeMillis();
        String shown = "[...document.querySelectorAll('dialog, [role=status]')].map(e => e.innerText).join(' | ')";
        while (System.currentTimeMillis() < end) {
            if (System.currentTimeMillis() - told > 60_000) {
                told = System.currentTimeMillis();
                stage("waiting for " + ending + ": " + js(shown));
            }
            try (Cursor found = files.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    new String[] {MediaStore.Downloads._ID, MediaStore.Downloads.SIZE},
                    MediaStore.Downloads.DISPLAY_NAME + " LIKE ?", new String[] {"%" + ending}, MediaStore.Downloads._ID + " DESC")) {
                if (found != null && found.moveToFirst()) {
                    long size = found.getLong(1);
                    if (size > 0 && size == last) return new long[] {found.getLong(0), size};
                    last = size;
                }
            }
            Thread.sleep(3000);
        }
        throw new AssertionError("no " + ending + " was saved; the page reads " + js(shown));
    }

    /** A 24-bit stereo WAV's samples. */
    static float[] readWave(byte[] bytes) {
        ByteBuffer in = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        for (int at = 12; at + 8 <= bytes.length; ) {
            int size = in.getInt(at + 4);
            if (in.getInt(at) == 0x61746164) {   // "data"
                float[] out = new float[size / 3];
                for (int i = 0; i < out.length; i++) {
                    int p = at + 8 + 3 * i;
                    out[i] = ((bytes[p] & 255) | (bytes[p + 1] & 255) << 8 | bytes[p + 2] << 16) / 8388608f;
                }
                return out;
            }
            at += 8 + size + (size & 1);
        }
        throw new AssertionError("no data in the WAV");
    }
}
