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
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/** What the tests in the emulator share: driving the page inside the app. */
abstract class AppTest {
    ActivityScenario<MainActivity> app;

    static boolean sent(byte[] records, int operation) {
        ByteBuffer in = ByteBuffer.wrap(records).order(ByteOrder.LITTLE_ENDIAN);
        for (int at = 0; at + 8 <= records.length; at += 8 + in.getInt(at + 4)) {
            if (in.getInt(at) == operation) return true;
        }
        return false;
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
        long end = System.currentTimeMillis() + seconds * 1000L;
        android.content.ContentResolver files = InstrumentationRegistry.getInstrumentation().getTargetContext().getContentResolver();
        long last = -1;
        while (System.currentTimeMillis() < end) {
            try (Cursor found = files.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                    new String[] {MediaStore.Downloads._ID, MediaStore.Downloads.SIZE},
                    MediaStore.Downloads.DISPLAY_NAME + " LIKE ?", new String[] {"%" + ending}, MediaStore.Downloads._ID + " DESC")) {
                if (found != null && found.moveToFirst()) {
                    long size = found.getLong(1);
                    if (size > 0 && size == last) {
                        Uri uri = ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, found.getLong(0));
                        try (InputStream in = files.openInputStream(uri)) {
                            ByteArrayOutputStream bytes = new ByteArrayOutputStream();
                            byte[] piece = new byte[65536];
                            for (int n; (n = in.read(piece)) > 0; ) bytes.write(piece, 0, n);
                            return bytes.toByteArray();
                        }
                    }
                    last = size;
                }
            }
            Thread.sleep(3000);
        }
        throw new AssertionError("no " + ending + " was saved; the page reads " + js("document.body.innerText.slice(0, 600)"));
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
