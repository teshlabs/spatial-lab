package com.teshlabs.spatiallab;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.database.Cursor;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.MediaStore;
import android.provider.Settings;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.nio.ByteBuffer;
import java.nio.ByteOrder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * Twenty saves to Downloads with no network, across every kind of file the app writes, several at
 * once and some pressed twice. Each file is then read back and checked.
 */
@RunWith(AndroidJUnit4.class)
public class SaveTest extends AppTest {
    private final ContentResolver files = InstrumentationRegistry.getInstrumentation().getTargetContext().getContentResolver();
    private final Set<Long> before = new HashSet<>();

    @Test
    public void twentySavesAcrossEveryFormat() throws Exception {
        shell("cmd connectivity airplane-mode enable");
        try {
            assertEquals(1, Settings.Global.getInt(files, Settings.Global.AIRPLANE_MODE_ON, 0));
            for (Found file : downloads()) before.add(file.id);
            app = ActivityScenario.launch(MainActivity.class);
            until("!!document.querySelector('[data-testid=new-song]')", 120);
            js(IMPORT);
            until("!!document.querySelector('.load button.open:not([disabled])') && !document.querySelector('.load li.pending:not(.refused)')", 240);
            js("document.querySelector('.load button.open').click()");
            until("!!document.querySelector('[data-testid=timeline]')", 240);
            click("Render", "button.render");

            int saves = 0;
            for (String format : new String[] {"WAV", "FLAC", "MP3"}) {
                for (String name : new String[] {"Binaural", "Stereo"}) {
                    pick(format);
                    clickNamed("Render " + name);
                    await(++saves);
                }
            }
            for (String name : new String[] {"ADM BWF", "speakers", "Ambisonics", "IAMF", "Stems"}) {
                String button = "[...document.querySelectorAll('dialog button[aria-label^=Render]:not([disabled])')].find(b => b.ariaLabel.includes('" + name + "'))";
                until(button, 300);
                js(button + ".click()");
                await(++saves);
            }
            clickNamed("Save session file");
            await(++saves);
            decisions();
            await(++saves);

            // Seven more without waiting for one another; the last made is pressed twice at once
            // and saved once.
            pick("WAV");
            clickNamed("Render Binaural");
            clickNamed("Render Stereo");
            js("(() => { const b = document.querySelector('button[aria-label=\"Render Stems\"]'); b.click(); b.click(); })()");
            clickNamed("Save session file");
            decisions();
            pick("FLAC");
            clickNamed("Render Binaural");
            until("!document.querySelector('button[aria-label=\"Render Stereo\"]').disabled", 300);
            clickNamed("Render Stereo");
            await(saves + 7);
            Thread.sleep(5000);

            List<Found> made = made();
            assertEquals("twenty files and no more", 20, made.size());
            Set<String> names = new HashSet<>();
            Set<String> kinds = new HashSet<>();
            for (Found file : made) {
                assertTrue("two files named " + file.name, names.add(file.name));
                kinds.add(check(file));
            }
            assertEquals("every kind", "[flac, iamf, json, mp3, spatiallab, wav, zip]", new java.util.TreeSet<>(kinds).toString());
            assertEquals("no save failed", "false", js("document.body.innerText.includes('was not saved')"));
            app.close();
        } finally {
            shell("cmd connectivity airplane-mode disable");
        }
    }

    private void pick(String format) throws InterruptedException {
        until("!!document.querySelector('[aria-label=\"Format of Binaural and Stereo\"]')", 60);
        js("[...document.querySelectorAll('[aria-label=\"Format of Binaural and Stereo\"] button')].find(b => b.textContent.trim() === '" + format + "').click()");
    }

    private void decisions() throws InterruptedException {
        js("[...document.querySelectorAll('dialog li')].find(l => l.textContent.includes('Decision file')).querySelector('button').click()");
    }

    /** Waits until so many new files are whole and visible. */
    private void await(int count) throws InterruptedException {
        long end = System.currentTimeMillis() + 600_000;
        while (made().size() < count) {
            assertTrue("save " + count + " never finished; the page reads " + js("document.querySelector('dialog')?.innerText"), System.currentTimeMillis() < end);
            Thread.sleep(1000);
        }
    }

    private static final class Found {
        long id, size;
        String name;
    }

    /** Every published file of the app's in Downloads; pending ones are not listed. */
    private List<Found> downloads() {
        List<Found> all = new ArrayList<>();
        try (Cursor found = files.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI,
                new String[] {MediaStore.Downloads._ID, MediaStore.Downloads.SIZE, MediaStore.Downloads.DISPLAY_NAME}, null, null, null)) {
            while (found != null && found.moveToNext()) {
                Found file = new Found();
                file.id = found.getLong(0);
                file.size = found.getLong(1);
                file.name = found.getString(2);
                all.add(file);
            }
        }
        return all;
    }

    private List<Found> made() {
        List<Found> all = downloads();
        all.removeIf(file -> before.contains(file.id));
        return all;
    }

    /** Reads a file back whole and checks its structure; answers with its kind. */
    private String check(Found file) throws IOException {
        byte[] bytes;
        Uri uri = ContentUris.withAppendedId(MediaStore.Downloads.EXTERNAL_CONTENT_URI, file.id);
        try (InputStream in = files.openInputStream(uri)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] piece = new byte[65536];
            for (int n; (n = in.read(piece)) > 0; ) out.write(piece, 0, n);
            bytes = out.toByteArray();
        }
        System.out.println(file.name + ": " + bytes.length + " bytes");
        assertEquals(file.name + " size", file.size, bytes.length);
        // A song with no logged choices has a decision file of an empty list.
        assertTrue(file.name + " is empty", bytes.length > 100 || file.name.endsWith(".json"));
        String kind = file.name.substring(file.name.lastIndexOf('.') + 1);
        ByteBuffer in = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN);
        String start = new String(bytes, 0, Math.min(12, bytes.length), StandardCharsets.ISO_8859_1);
        switch (kind) {
            case "wav":
                assertTrue(file.name, start.startsWith("RIFF") && start.endsWith("WAVE"));
                assertEquals(file.name + " length in its header", bytes.length - 8, in.getInt(4));
                boolean data = false;
                for (int at = 12; at + 8 <= bytes.length; at += 8 + in.getInt(at + 4) + (in.getInt(at + 4) & 1)) {
                    if (in.getInt(at) == 0x61746164) data = in.getInt(at + 4) > 48000 && at + 8 + in.getInt(at + 4) <= bytes.length;
                }
                assertTrue(file.name + " has no whole data chunk", data);
                break;
            case "flac":
                assertTrue(file.name, start.startsWith("fLaC"));
                break;
            case "mp3":
                assertTrue(file.name, start.startsWith("ID3") || ((bytes[0] & 255) == 255 && (bytes[1] & 224) == 224));
                break;
            case "zip":
            case "spatiallab":
                assertTrue(file.name, start.startsWith("PK"));
                // The end of central directory, without which the archive is cut short.
                assertEquals(file.name + " end", 0x06054b50, in.getInt(bytes.length - 22));
                break;
            case "json":
                String text = new String(bytes, StandardCharsets.UTF_8);
                assertTrue(file.name, text.startsWith("[") && text.trim().endsWith("]"));
                break;
            case "iamf":
                // The sequence header: OBU type 31, then the four letters.
                assertTrue(file.name, (bytes[0] & 0xf8) == 0xf8 && new String(bytes, 2, 4, StandardCharsets.ISO_8859_1).equals("iamf"));
                break;
            default:
                throw new AssertionError("unexpected " + file.name);
        }
        return kind;
    }

    private static void shell(String command) throws IOException, InterruptedException {
        ParcelFileDescriptor out = InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(command);
        try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(out)) {
            while (in.read() >= 0) { }
        }
        Thread.sleep(2000);
    }
}
