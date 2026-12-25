package com.teshlabs.spatiallab;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.ContentUris;
import android.database.Cursor;
import android.net.Uri;
import android.provider.MediaStore;
import android.util.Log;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * Opens the demo in the app, plays it through the phone's audio, renders it with the native
 * engine and compares that with the file the app's own export makes in the browser engine.
 */
@RunWith(AndroidJUnit4.class)
public class DemoTest {
    private static final int RATE = 48000;
    /** The limiters' look-ahead, which an exported file has taken out and playback has not. */
    private static final int LATENCY = 702;
    /** Operations of the records, as engine/native/protocol.h numbers them. */
    private static final int PLAY = 34, LANES = 39;
    private ActivityScenario<MainActivity> app;

    @Test
    public void demoPlaysAndRendersAsTheBrowserDoes() throws Exception {
        Bridge.log = new ByteArrayOutputStream();
        app = ActivityScenario.launch(MainActivity.class);

        stage("opened");
        click("Play the demo", "button");
        until("!!document.querySelector('[data-testid=timeline]')", 240);
        // The song goes to the engine once the phone has stored its recordings, its lanes just after.
        long end = System.currentTimeMillis() + 240_000;
        while (!sent(Bridge.log.toByteArray(), LANES)) {
            assertTrue("the song was never sent to the engine", System.currentTimeMillis() < end);
            Thread.sleep(500);
        }
        // Playback takes the loudness match once the song has been measured, as a render does.
        js("[...document.querySelectorAll('nav[aria-label=Screens] button')].find(b => b.textContent.trim() === 'Console').click()");
        until("document.querySelector('[data-testid=match]')?.dataset.done === '1'", 600);
        Thread.sleep(3000);
        byte[] loaded = Bridge.log.toByteArray();
        // What follows is not needed, and the test's heap is small.
        Bridge.log = null;
        // Played from the Session screen: the Console's meters are too much for the emulator's graphics.
        js("[...document.querySelectorAll('nav[aria-label=Screens] button')].find(b => b.textContent.trim() === 'Session').click()");
        stage("loaded the demo, " + loaded.length + " bytes of records");

        js("document.querySelector('[aria-label=Play]').click()");
        until("+document.querySelector('[data-testid=transport]').dataset.frame > " + 8 * RATE, 120);
        assertEquals("\"0\"", js("document.querySelector('[data-testid=transport]').dataset.stalls"));
        js("document.querySelector('[aria-label=Pause]').click()");
        stage("played eight seconds");

        js("[...document.querySelectorAll('nav[aria-label=Screens] button')].find(b => b.textContent.trim() === 'Console').click()");
        click("Master", "button");
        clickNamed("Binaural, 24-bit WAV");
        float[] web = readWave(download("binaural.wav", 600));
        app.close();
        stage("exported in the browser engine");

        // The records that loaded the song, then play.
        ByteBuffer play = ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putInt(PLAY).putInt(0);
        byte[] records = Arrays.copyOf(loaded, loaded.length + 8);
        System.arraycopy(play.array(), 0, records, loaded.length, 8);
        loaded = null;
        int frames = Math.min(web.length / 2, 57 * RATE);
        File audio = new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getFilesDir(), "audio");
        float[] here = Native.offline(audio.getAbsolutePath(), records, frames + LATENCY);

        stage("rendered in the native engine");
        double signal = 0, difference = 0;
        for (int i = 0; i < 2 * frames; i++) {
            float live = here[i + 2 * LATENCY];
            signal += (double) web[i] * web[i];
            difference += (double) (web[i] - live) * (web[i] - live);
        }
        double db = 10 * Math.log10(difference / signal);
        Log.i("DemoTest", "native differs from the web render by " + db + " dB");
        System.out.println("native differs from the web render by " + db + " dB");
        assertTrue("silent", signal / frames > 1e-4);
        assertTrue("native differs from the web render by " + db + " dB", db < -40);
    }

    private static boolean sent(byte[] records, int operation) {
        ByteBuffer in = ByteBuffer.wrap(records).order(ByteOrder.LITTLE_ENDIAN);
        for (int at = 0; at + 8 <= records.length; at += 8 + in.getInt(at + 4)) {
            if (in.getInt(at) == operation) return true;
        }
        return false;
    }

    private static void stage(String reached) {
        Log.i("DemoTest", reached);
    }

    private String js(String script) throws InterruptedException {
        CountDownLatch done = new CountDownLatch(1);
        String[] result = new String[1];
        app.onActivity(activity -> activity.web.evaluateJavascript(script, value -> {
            result[0] = value;
            done.countDown();
        }));
        assertTrue("the page did not answer", done.await(60, TimeUnit.SECONDS));
        return result[0];
    }

    private void until(String condition, int seconds) throws InterruptedException {
        long end = System.currentTimeMillis() + seconds * 1000L;
        while (!"true".equals(js("(() => { try { return !!(" + condition + "); } catch { return false; } })()"))) {
            if (System.currentTimeMillis() > end) {
                throw new AssertionError("waited for " + condition + "; the page reads " + js("document.body.innerText.slice(0, 600)"));
            }
            Thread.sleep(500);
        }
    }

    /** Waits for the element whose text starts so, and clicks it. */
    private void click(String text, String tag) throws InterruptedException {
        String find = "[...document.querySelectorAll('" + tag + "')].find(b => !b.disabled && b.textContent.trim().startsWith('" + text + "'))";
        until(find, 120);
        js(find + ".click()");
    }

    /** The same for a button known by its label. */
    private void clickNamed(String label) throws InterruptedException {
        String find = "document.querySelector('button[aria-label=\\\"" + label + "\\\"]:not([disabled])')";
        until(find, 120);
        js(find + ".click()");
    }

    /** The bytes of the file in Downloads whose name ends so, once it is whole. */
    private byte[] download(String ending, int seconds) throws InterruptedException, IOException {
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
    private static float[] readWave(byte[] bytes) {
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
