package com.teshlabs.spatiallab;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.util.Log;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * Opens the demo in the app, plays it through the phone's audio, renders it with the native
 * engine and compares that with the file the app's own export makes in the browser engine.
 */
@RunWith(AndroidJUnit4.class)
public class DemoTest extends AppTest {
    private static final int RATE = 48000;
    /** The limiters' look-ahead, which an exported file has taken out and playback has not. */
    private static final int LATENCY = 702;
    /** Operations of the records, as engine/native/protocol.h numbers them. */
    private static final int PLAY = 34, LANES = 39;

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
        try {
            until("+document.querySelector('[data-testid=transport]').dataset.frame > " + 8 * RATE, 120);
        } catch (AssertionError stopped) {
            // What the audio did, to tell an engine that fell behind from a device that took nothing.
            String attributes = js("JSON.stringify(Object.assign({}, document.querySelector('[data-testid=transport]').dataset))");
            String button = js("[...document.querySelectorAll('[aria-label=Play], [aria-label=Pause]')].map(b => b.getAttribute('aria-label') + (b.disabled ? ' off' : '')).join()");
            throw new AssertionError("audio " + Native.stream() + "; transport " + attributes + "; button " + button + "; " + stopped.getMessage());
        }
        assertEquals("\"0\"", js("document.querySelector('[data-testid=transport]').dataset.stalls"));
        js("document.querySelector('[aria-label=Pause]').click()");
        stage("played eight seconds");

        // From the Render button here rather than the Master screen: the Console's graphics can take
        // the emulator down, and both call the same export.
        click("Render", "button.render");
        clickNamed("Render Binaural");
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
        double there = 0;
        for (int i = 0; i < 2 * frames; i++) there += (double) here[i + 2 * LATENCY] * here[i + 2 * LATENCY];
        // Says which of the two is wrong when one comes out silent.
        String levels = String.format(java.util.Locale.ROOT, " (web %.1f dB, native %.1f dB over %d frames)",
                10 * Math.log10(signal / frames), 10 * Math.log10(there / frames), frames);
        Log.i("DemoTest", "native differs from the web render by " + db + " dB");
        System.out.println("native differs from the web render by " + db + " dB");
        assertTrue("silent", signal / frames > 1e-4);
        assertTrue("native differs from the web render by " + db + " dB" + levels, db < -40);
    }
}
