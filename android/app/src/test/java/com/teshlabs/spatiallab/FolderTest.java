package com.teshlabs.spatiallab;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertThrows;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;
import java.util.Set;
import org.junit.Test;

public class FolderTest {
    /** Files held in memory, addressed by their names. */
    private static final class Held implements Folder.Tree {
        final Map<String, ByteArrayOutputStream> files = new HashMap<>();

        @Override
        public String create(String name, String type) {
            files.put(name, new ByteArrayOutputStream());
            return name;
        }

        @Override
        public String find(String name) {
            return files.containsKey(name) ? name : null;
        }

        @Override
        public OutputStream write(String address) {
            return files.get(address);
        }

        @Override
        public long size(String address) {
            return files.get(address).size();
        }

        @Override
        public String rename(String address, String name) throws IOException {
            if (files.containsKey(name)) throw new IOException("taken");
            files.put(name, files.remove(address));
            return name;
        }

        @Override
        public void delete(String address) {
            files.remove(address);
        }
    }

    private static void backUp(Saver saver, byte[] bytes) throws Saver.Failed {
        int handle = saver.open("Song.spatiallab", "", bytes.length);
        saver.write(handle, bytes);
        saver.close(handle);
    }

    @Test
    public void aBackupReplacesTheLastOne() throws Exception {
        Held tree = new Held();
        Saver saver = new Saver(new Folder(tree));
        backUp(saver, new byte[] {1});
        backUp(saver, new byte[] {2, 3});
        assertEquals(Set.of("Song.spatiallab"), tree.files.keySet());
        assertArrayEquals(new byte[] {2, 3}, tree.files.get("Song.spatiallab").toByteArray());
    }

    @Test
    public void oneCutShortLeavesTheLastGoodCopy() throws Exception {
        Held tree = new Held();
        Saver saver = new Saver(new Folder(tree));
        backUp(saver, new byte[] {1});
        // The app killed part way: the file is never closed.
        saver.write(saver.open("Song.spatiallab", "", 2), new byte[] {9});
        assertArrayEquals(new byte[] {1}, tree.files.get("Song.spatiallab").toByteArray());
        // The next one clears away what was left.
        Saver after = new Saver(new Folder(tree));
        int handle = after.open("Song.spatiallab", "", 2);
        after.write(handle, new byte[] {4});
        assertThrows(Saver.Failed.class, () -> after.close(handle));
        assertEquals(Set.of("Song.spatiallab"), tree.files.keySet());
        assertArrayEquals(new byte[] {1}, tree.files.get("Song.spatiallab").toByteArray());
    }
}
