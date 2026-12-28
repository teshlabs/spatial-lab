package com.teshlabs.spatiallab;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.net.Uri;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.file.Files;
import java.util.Arrays;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * The app's own import: WAV samples kept as they are, compressed files through Android's
 * decoders, and a song made from picked files without the page ever reading them.
 */
@RunWith(AndroidJUnit4.class)
public class NativeImportTest extends AppTest {
    private final File cache = InstrumentationRegistry.getInstrumentation().getTargetContext().getCacheDir();

    @Test
    public void keepsSamplesAndDecodes() throws Exception {
        File stereo = wav("native st.wav", 2, 16, false);
        File dual = wav("native dual.wav", 2, 24, true);
        File[] files = {stereo, dual, asset("flac.flac"), asset("flac.wav"), asset("mp3.mp3"), asset("aac.m4a"), asset("alac.m4a")};
        app = ActivityScenario.launch(MainActivity.class);
        until("!!document.querySelector('[data-testid=new-song]')", 120);

        JSONObject st = bring(files, stereo, "t-st");
        assertEquals("s16", st.getString("ext"));
        assertEquals(2, st.getInt("channels"));
        assertArrayEquals("16-bit samples as they were", data(stereo), stored("t-st.s16"));

        JSONObject one = bring(files, dual, "t-dual");
        assertEquals("s24", one.getString("ext"));
        assertEquals("dual mono kept once", 1, one.getInt("channels"));
        byte[] both = data(dual), kept = stored("t-dual.s24");
        assertEquals(both.length / 2, kept.length);
        for (int i = 0; i < kept.length; i++) assertEquals(both[i / 3 * 6 + i % 3], kept[i]);

        // Lossless: the decoder and the converter give what the same samples in a WAV give.
        bring(files, files[3], "t-ref");
        JSONObject flac = bring(files, files[2], "t-flac");
        assertEquals("s24", flac.getString("ext"));
        assertArrayEquals("24-bit FLAC to the sample", stored("t-ref.s24"), stored("t-flac.s24"));

        for (File lossy : new File[] {files[4], files[5]}) {
            JSONObject made = bring(files, lossy, "t-" + lossy.getName().substring(0, 3));
            // The MP3 has the same sound on both sides, so one is kept; the AAC's sides differ.
            assertEquals(lossy.getName(), lossy == files[4] ? 1 : 2, made.getInt("channels"));
            assertTrue(lossy.getName() + " " + made, Math.abs(made.getInt("frames") - 24000) < 2500);
        }
        // Android cannot decode Apple Lossless, so that one is left to the page.
        app.onActivity(activity -> assertTrue(!activity.imports.start(files[6].getName(), files[6].length(), "t-alac")));

        // Through the screen: the input holds only the names and sizes, so sound can only have
        // come from the app's own reading.
        app.onActivity(activity -> activity.imports.picked(new Uri[] {Uri.fromFile(stereo), Uri.fromFile(dual)}));
        js("(() => { const t = new DataTransfer();"
                + "t.items.add(new File([new Uint8Array(" + stereo.length() + ")], 'native st.wav'));"
                + "t.items.add(new File([new Uint8Array(" + dual.length() + ")], 'native dual.wav'));"
                + "const i = document.querySelector('[data-testid=new-song]'); i.files = t.files;"
                + "i.dispatchEvent(new Event('change', { bubbles: true })); })()");
        until("!!document.querySelector('.load button.open:not([disabled])') && !document.querySelector('.load li.pending:not(.refused)')", 240);
        js("document.querySelector('.load button.open').click()");
        until("!!document.querySelector('[data-testid=timeline]')", 240);
        click("Render", "button.render");
        clickNamed("Render Stereo");
        float[] out = readWave(download("stereo.wav", 300));
        float peak = 0;
        for (float v : out) peak = Math.max(peak, Math.abs(v));
        assertTrue("the render is silent", peak > 0.05f);
        app.close();
    }

    /** Imports one of the files and waits for what was made. */
    private JSONObject bring(File[] all, File file, String id) throws Exception {
        Uri[] uris = new Uri[all.length];
        for (int i = 0; i < all.length; i++) uris[i] = Uri.fromFile(all[i]);
        app.onActivity(activity -> {
            activity.imports.picked(uris);
            assertTrue(file.getName() + " was not taken", activity.imports.start(file.getName(), file.length(), id));
        });
        long end = System.currentTimeMillis() + 120_000;
        while (true) {
            String[] state = new String[1];
            app.onActivity(activity -> state[0] = activity.imports.state(id));
            JSONObject now = new JSONObject(state[0]);
            if (now.getDouble("done") >= 1) {
                assertTrue(file.getName() + ": " + now, !now.has("error"));
                return now;
            }
            assertTrue(file.getName() + " never ended", System.currentTimeMillis() < end);
            Thread.sleep(100);
        }
    }

    private byte[] stored(String name) throws IOException {
        return Files.readAllBytes(new File(cache.getParentFile(), "files/stored/" + name).toPath());
    }

    private static byte[] data(File wav) throws IOException {
        byte[] all = Files.readAllBytes(wav.toPath());
        return Arrays.copyOfRange(all, 44, all.length);
    }

    private File wav(String name, int channels, int bits, boolean same) throws IOException {
        int frames = 96000, width = bits / 8;
        ByteBuffer out = ByteBuffer.allocate(44 + frames * channels * width).order(ByteOrder.LITTLE_ENDIAN);
        out.put("RIFF".getBytes()).putInt(out.capacity() - 8).put("WAVEfmt ".getBytes()).putInt(16);
        out.putShort((short) 1).putShort((short) channels).putInt(48000).putInt(48000 * channels * width);
        out.putShort((short) (channels * width)).putShort((short) bits).put("data".getBytes()).putInt(frames * channels * width);
        for (int i = 0; i < frames; i++) {
            for (int c = 0; c < channels; c++) {
                int v = (int) ((1 << (bits - 3)) * Math.sin(i * 0.03 * (same ? 1 : c + 1)));
                for (int b = 0; b < width; b++) out.put((byte) (v >> (8 * b)));
            }
        }
        File file = new File(cache, name);
        Files.write(file.toPath(), out.array());
        return file;
    }

    private File asset(String name) throws IOException {
        File file = new File(cache, name);
        try (InputStream in = InstrumentationRegistry.getInstrumentation().getContext().getAssets().open(name);
                OutputStream out = new FileOutputStream(file)) {
            byte[] piece = new byte[8192];
            for (int n; (n = in.read(piece)) > 0; ) out.write(piece, 0, n);
        }
        return file;
    }
}
