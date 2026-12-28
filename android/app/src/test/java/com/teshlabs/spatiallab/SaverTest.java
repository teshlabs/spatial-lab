package com.teshlabs.spatiallab;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;
import static org.junit.Assert.assertTrue;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import org.junit.Test;

public class SaverTest {
    private static final class File implements Saver.Target {
        final String name;
        final ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        boolean published, deleted;
        long room = Long.MAX_VALUE;

        File(String name) {
            this.name = name;
        }

        @Override
        public OutputStream stream() {
            return new OutputStream() {
                @Override
                public void write(int b) throws IOException {
                    if (bytes.size() >= room) throw new IOException("write failed: ENOSPC (No space left on device)");
                    bytes.write(b);
                }
            };
        }

        @Override
        public long size() {
            return bytes.size();
        }

        @Override
        public String publish() {
            published = true;
            return name;
        }

        @Override
        public String address() {
            return "content://" + name;
        }

        @Override
        public void delete() {
            deleted = true;
        }
    }

    private static final class Folder implements Saver.Store {
        final List<File> files = new ArrayList<>();
        long free = 1L << 30, room = Long.MAX_VALUE;

        @Override
        public Saver.Target create(String name, String type) {
            File file = new File(name);
            file.room = room;
            files.add(file);
            return file;
        }

        @Override
        public boolean taken(String name) {
            return files.stream().anyMatch(f -> !f.deleted && f.name.equals(name));
        }

        @Override
        public long free() {
            return free;
        }
    }

    private final Folder folder = new Folder();
    private final Saver saver = new Saver(folder);

    @Test
    public void overlappingSavesKeepTheirOwnBytes() throws Saver.Failed {
        int one = saver.open("mix.wav", "audio/wav", 6);
        saver.write(one, new byte[] {1, 1, 1});
        int two = saver.open("other.wav", "audio/wav", 4);
        saver.write(two, new byte[] {2, 2});
        saver.write(one, new byte[] {1, 1, 1});
        saver.write(two, new byte[] {2, 2});
        assertEquals("other.wav", saver.close(two).name);
        assertEquals("mix.wav", saver.close(one).name);
        assertArrayEquals(new byte[] {1, 1, 1, 1, 1, 1}, folder.files.get(0).bytes.toByteArray());
        assertArrayEquals(new byte[] {2, 2, 2, 2}, folder.files.get(1).bytes.toByteArray());
        assertTrue(folder.files.stream().allMatch(f -> f.published && !f.deleted));
    }

    @Test
    public void aTakenNameGetsANumber() throws Saver.Failed {
        for (int i = 0; i < 3; i++) saver.close(saver.open("A song.wav", "audio/wav", 0));
        assertEquals(Arrays.asList("A song.wav", "A song (2).wav", "A song (3).wav"),
                Arrays.asList(folder.files.get(0).name, folder.files.get(1).name, folder.files.get(2).name));
    }

    @Test
    public void aCancelledSaveIsDeletedAndCannotBeWritten() throws Saver.Failed {
        int handle = saver.open("mix.wav", "audio/wav", 4);
        saver.write(handle, new byte[] {1, 2});
        saver.cancel(handle);
        assertTrue(folder.files.get(0).deleted);
        assertThrows(Saver.Failed.class, () -> saver.write(handle, new byte[] {3}));
        assertThrows(Saver.Failed.class, () -> saver.close(handle));
    }

    @Test
    public void aFullPhoneIsSaidAndThePartDeleted() throws Saver.Failed {
        folder.free = 1 << 20;
        Saver.Failed refused = assertThrows(Saver.Failed.class, () -> saver.open("big.wav", "audio/wav", 1 << 30));
        assertTrue(refused.getMessage(), refused.getMessage().startsWith("There is not enough free space"));
        assertTrue(folder.files.isEmpty());

        folder.free = 1L << 30;
        folder.room = 3;
        int handle = saver.open("mix.wav", "audio/wav", 8);
        Saver.Failed full = assertThrows(Saver.Failed.class, () -> saver.write(handle, new byte[8]));
        assertEquals("The phone ran out of space.", full.getMessage());
        assertTrue(folder.files.get(0).deleted);
    }

    @Test
    public void aShortFileIsNeverPublished() throws Saver.Failed {
        int handle = saver.open("mix.wav", "audio/wav", 4);
        saver.write(handle, new byte[] {1});
        assertThrows(Saver.Failed.class, () -> saver.close(handle));
        assertTrue(folder.files.get(0).deleted && !folder.files.get(0).published);
    }

    @Test
    public void namesLoseWhatAFolderCannotHold() {
        assertEquals("a_b_c.wav", Saver.clean("a/b:c.wav"));
        assertEquals("_hidden", Saver.clean(".hidden"));
    }
}
