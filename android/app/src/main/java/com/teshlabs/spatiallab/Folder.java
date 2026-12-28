package com.teshlabs.spatiallab;

import java.io.IOException;
import java.io.OutputStream;

/**
 * A folder of the person's choosing, for backups. A file is written beside the one it replaces and
 * takes its name only when whole, so a backup cut short leaves the last good one.
 */
final class Folder implements Saver.Store {
    /** The folder's files: the phone's document provider, or a stand-in in the tests. */
    interface Tree {
        /** A new file, whose address is returned. */
        String create(String name, String type) throws IOException;

        /** The address of the file of this name, or null. */
        String find(String name) throws IOException;

        OutputStream write(String address) throws IOException;

        long size(String address) throws IOException;

        /** The file's new address. */
        String rename(String address, String name) throws IOException;

        void delete(String address);
    }

    private static final String PARTIAL = ".partial";

    private final Tree tree;

    Folder(Tree tree) {
        this.tree = tree;
    }

    @Override
    public Saver.Target create(String name, String type) throws IOException {
        String left = tree.find(name + PARTIAL);
        if (left != null) tree.delete(left);
        String made = tree.create(name + PARTIAL, type);
        return new Saver.Target() {
            private String address = made;

            @Override
            public OutputStream stream() throws IOException {
                return tree.write(address);
            }

            @Override
            public long size() throws IOException {
                return tree.size(address);
            }

            @Override
            public String publish() throws IOException {
                // The old copy goes only now, with the new one whole.
                String old = tree.find(name);
                if (old != null) tree.delete(old);
                address = tree.rename(address, name);
                return name;
            }

            @Override
            public String address() {
                return address;
            }

            @Override
            public void delete() {
                tree.delete(address);
            }
        };
    }

    /** A backup replaces its earlier copy rather than taking another name. */
    @Override
    public boolean taken(String name) {
        return false;
    }

    /** A document provider does not say; running out shows as a failed write. */
    @Override
    public long free() {
        return Long.MAX_VALUE / 2;
    }
}
