package com.teshlabs.spatiallab;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.FilterInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.nio.file.Files;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Random;
import org.junit.Before;
import org.junit.Rule;
import org.junit.Test;
import org.junit.rules.TemporaryFolder;

public class DownloadTest {
    @Rule public final TemporaryFolder folder = new TemporaryFolder();

    private final byte[] apk = new byte[1_000_000];
    private String sum;
    private final List<Long> asked = new ArrayList<>();

    @Before
    public void make() throws IOException {
        new Random(1).nextBytes(apk);
        File file = folder.newFile("reference");
        try (OutputStream out = new FileOutputStream(file)) {
            out.write(apk);
        }
        sum = Download.sum(file);
    }

    private Download.Source server(boolean ranges) {
        return from -> {
            asked.add(from);
            int at = ranges ? (int) from : 0;
            return new Download.Answer(new ByteArrayInputStream(apk, at, apk.length - at), ranges && from > 0);
        };
    }

    /** A connection that drops after some bytes. */
    private Download.Source dropping(int after) {
        return from -> new Download.Answer(new FilterInputStream(new ByteArrayInputStream(apk)) {
            private int given;

            @Override
            public int read(byte[] b) throws IOException {
                if (given >= after) throw new IOException("connection lost");
                int n = super.read(b, 0, Math.min(b.length, after - given));
                given += n;
                return n;
            }
        }, false);
    }

    private File cache() throws IOException {
        File cache = new File(folder.getRoot(), "cache");
        cache.mkdirs();
        return cache;
    }

    @Test
    public void aBrokenDownloadCarriesOnWhereItStopped() throws IOException {
        File cache = cache();
        assertThrows(IOException.class, () -> Download.fetch(cache, sum, dropping(300_000), at -> true));
        File whole = Download.fetch(cache, sum, server(true), at -> true);
        assertEquals(Arrays.asList(300_000L), asked);
        assertArrayEquals(apk, Files.readAllBytes(whole.toPath()));
    }

    @Test
    public void aServerThatWillNotResumeStartsAgain() throws IOException {
        File cache = cache();
        assertThrows(IOException.class, () -> Download.fetch(cache, sum, dropping(300_000), at -> true));
        File whole = Download.fetch(cache, sum, server(false), at -> true);
        assertArrayEquals(apk, Files.readAllBytes(whole.toPath()));
    }

    @Test
    public void wrongBytesAreThrownAway() throws IOException {
        File cache = cache();
        String other = sum.replace(sum.charAt(0), sum.charAt(0) == '0' ? '1' : '0');
        assertThrows(IOException.class, () -> Download.fetch(cache, other, server(true), at -> true));
        assertEquals(0, cache.list().length);
    }

    @Test
    public void stoppingKeepsWhatArrived() throws IOException {
        File cache = cache();
        assertThrows(Download.Stopped.class, () -> Download.fetch(cache, sum, server(true), at -> at < 200_000));
        File part = new File(cache, "update-" + sum + ".part");
        assertTrue(part.length() >= 200_000 && part.length() < apk.length);
        Download.fetch(cache, sum, server(true), at -> true);
        assertFalse(part.exists());
    }

    @Test
    public void aWholeFileIsNotFetchedTwiceAndOlderOnesGo() throws IOException {
        File cache = cache();
        new File(cache, "update.apk").createNewFile();
        Download.fetch(cache, sum, server(true), at -> true);
        Download.fetch(cache, sum, server(true), at -> true);
        assertEquals(1, asked.size());
        assertEquals(1, cache.list().length);
    }
}
