package com.teshlabs.spatiallab;

import static org.junit.Assert.assertTrue;

import android.provider.MediaStore;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * A song of the length people make, four minutes in four stems, rendered to every kind of file
 * from the Render screen. The other tests use a few seconds, which hides whatever grows with
 * length.
 */
@RunWith(AndroidJUnit4.class)
public class FullSongTest extends AppTest {
    private static final int SECONDS = 240;
    private static final String SONG = IMPORT.replace("n = 5 * 48000", "n = " + SECONDS + " * 48000")
            .replace("const input =", "picked.items.add(new File([wav(2, 330)], 'kept pads.wav', { type: 'audio/wav' }));"
                    + "picked.items.add(new File([wav(2, 550)], 'kept voice.wav', { type: 'audio/wav' }));"
                    + "const input =");

    /** The files of a full song come to gigabytes, more than the emulator holds at once. */
    private static void clear() {
        InstrumentationRegistry.getInstrumentation().getTargetContext().getContentResolver()
                .delete(MediaStore.Downloads.EXTERNAL_CONTENT_URI, null, null);
    }

    @Test
    public void rendersAFullSongToEveryFormat() throws Exception {
        // What earlier tests saved ends in the same letters and would be taken for this one's.
        clear();
        app = ActivityScenario.launch(MainActivity.class);
        until("!!document.querySelector('[data-testid=new-song]')", 120);
        js(SONG);
        until("!!document.querySelector('.load button.open:not([disabled])') && !document.querySelector('.load li.pending:not(.refused)')", 900);
        js("document.querySelector('.load button.open').click()");
        until("!!document.querySelector('[data-testid=timeline]')", 240);
        click("Render", "button.render");
        // 16 bits of two channels would be the smallest of these; each is whole or far short.
        long whole = 48000L * 4 * SECONDS;

        clickNamed("Render Binaural");
        assertTrue(saved(".wav", 900)[1] > whole);
        stage("full song: binaural WAV");
        clear();
        for (String format : new String[] {"FLAC", "MP3"}) {
            js("[...document.querySelectorAll('[aria-label=\"Format of Binaural and Stereo\"] button')].find(b => b.textContent.trim() === '" + format + "').click()");
            clickNamed("Render Stereo");
            saved("." + format.toLowerCase(java.util.Locale.ROOT), 900);
            clear();
            stage("full song: stereo " + format);
        }
        String[][] more = {{"ADM BWF", " ADM.wav"}, {"speakers", " 7.1.4.wav"}, {"Ambisonics", "AmbiX.wav"}, {"IAMF", ".iamf"}, {"Stems", ".zip"}};
        for (String[] kind : more) {
            String button = "[...document.querySelectorAll('dialog button[aria-label^=Render]:not([disabled])')].find(b => b.ariaLabel.includes('" + kind[0] + "'))";
            until(button, 900);
            js(button + ".click()");
            long[] file = saved(kind[1], 1200);
            assertTrue(kind[0] + " is short", file[1] > 1_000_000);
            stage("full song: " + kind[0]);
            clear();
        }
        app.close();
    }
}
