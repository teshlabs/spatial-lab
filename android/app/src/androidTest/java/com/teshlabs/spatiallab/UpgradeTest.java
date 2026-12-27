package com.teshlabs.spatiallab;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;
import static org.junit.Assume.assumeTrue;

import android.content.pm.PackageInfo;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.io.DataInputStream;
import java.io.DataOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.util.Arrays;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * A song made in the published app must open after an update and sound as it did. Run in two
 * parts by tools/emulator-test.sh: `make` in the old app, then, with the new build installed
 * over it, `check`. Without the `upgrade` argument neither runs.
 */
@RunWith(AndroidJUnit4.class)
public class UpgradeTest extends AppTest {
    private static final int RATE = 48000, FRAMES = 4 * RATE, PLAY = 34, LANES = 39;
    /** Two stems, made in the page and handed to the Import stems button as picked files are. */
    private static final String IMPORT = "(() => {"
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

    @Test
    public void make() throws Exception {
        assumeTrue("make".equals(InstrumentationRegistry.getArguments().getString("upgrade")));
        assertEquals("the app to update from", 227, version());
        Bridge.log = new ByteArrayOutputStream();
        app = ActivityScenario.launch(MainActivity.class);
        until("!!document.querySelector('[data-testid=new-song]')", 120);
        js(IMPORT);
        until("!!document.querySelector('.load button.open:not([disabled])')", 240);
        js("document.querySelector('.load button.open').click()");
        float[] heard = render();
        keep(heard, project());
        app.close();
    }

    @Test
    public void check() throws Exception {
        assumeTrue("check".equals(InstrumentationRegistry.getArguments().getString("upgrade")));
        assertTrue("the update is installed", version() > 227);
        Bridge.log = new ByteArrayOutputStream();
        app = ActivityScenario.launch(MainActivity.class);
        click("Song 1", "button.song");
        float[] now = render();
        String song = project();
        app.close();

        try (DataInputStream in = new DataInputStream(new FileInputStream(kept()))) {
            String before = in.readUTF();
            assertTrue("the song lost a sound: " + song, song.contains("kept bass") && song.contains("kept keys"));
            assertEquals("the sounds, their places and levels", before, song);
            double signal = 0, difference = 0;
            for (float sample : now) {
                float then = in.readFloat();
                signal += (double) then * then;
                difference += (double) (sample - then) * (sample - then);
            }
            assertTrue("silent", signal / FRAMES > 1e-6);
            double db = 10 * Math.log10(difference / signal + 1e-20);
            System.out.println("after the update the song differs by " + db + " dB");
            assertTrue("after the update the song differs by " + db + " dB", db < -90);
        }
    }

    private static int version() throws Exception {
        android.content.Context context = InstrumentationRegistry.getInstrumentation().getTargetContext();
        PackageInfo info = context.getPackageManager().getPackageInfo(context.getPackageName(), 0);
        return (int) info.getLongVersionCode();
    }

    private static File kept() {
        return new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getFilesDir(), "upgrade-reference");
    }

    private static void keep(float[] heard, String song) throws Exception {
        try (DataOutputStream out = new DataOutputStream(new FileOutputStream(kept()))) {
            out.writeUTF(song);
            for (float sample : heard) out.writeFloat(sample);
        }
    }

    /** What the app plays of the open song, from the records it sends its engine. */
    private float[] render() throws Exception {
        until("!!document.querySelector('[data-testid=timeline]')", 240);
        long end = System.currentTimeMillis() + 240_000;
        while (!sent(Bridge.log.toByteArray(), LANES)) {
            assertTrue("the song was never sent to the engine", System.currentTimeMillis() < end);
            Thread.sleep(500);
        }
        js("[...document.querySelectorAll('nav[aria-label=Screens] button')].find(b => b.textContent.trim() === 'Console').click()");
        until("document.querySelector('[data-testid=match]')?.dataset.done === '1'", 600);
        js("[...document.querySelectorAll('nav[aria-label=Screens] button')].find(b => b.textContent.trim() === 'Session').click()");
        Thread.sleep(3000);
        byte[] loaded = Bridge.log.toByteArray();
        byte[] records = Arrays.copyOf(loaded, loaded.length + 8);
        System.arraycopy(ByteBuffer.allocate(8).order(ByteOrder.LITTLE_ENDIAN).putInt(PLAY).putInt(0).array(), 0, records, loaded.length, 8);
        File audio = new File(InstrumentationRegistry.getInstrumentation().getTargetContext().getFilesDir(), "audio");
        return Native.offline(audio.getAbsolutePath(), records, FRAMES);
    }

    /** The stored song's sounds, as far as they decide what is heard. */
    private String project() throws Exception {
        js("window.kept = ''; (async () => {"
                + " const root = await (await navigator.storage.getDirectory()).getDirectoryHandle('projects');"
                + " for await (const [, dir] of root.entries()) {"
                + "  const p = JSON.parse(await (await (await dir.getFileHandle('project.json')).getFile()).text());"
                + "  window.kept = JSON.stringify(p.sounds.map((s) => [s.name, s.channels, s.azimuth, s.elevation, s.distance, s.mode, s.level, s.clips.length]));"
                + " } })()");
        until("window.kept !== ''", 60);
        return js("window.kept");
    }
}
