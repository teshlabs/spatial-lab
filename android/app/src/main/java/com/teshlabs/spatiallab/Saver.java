package com.teshlabs.spatiallab;

import java.io.IOException;
import java.io.OutputStream;
import java.util.HashMap;
import java.util.Map;

/**
 * Files on their way to Downloads. Each has its own handle, is hidden until it is whole, and is
 * checked for size before it is published; one that fails or is given up leaves nothing behind.
 */
final class Saver {
    /** Where files are kept: MediaStore on a phone, a stand-in in the tests. */
    interface Store {
        /** A hidden new file. */
        Target create(String name, String type) throws IOException;

        boolean taken(String name);

        /** Bytes free for new files. */
        long free();
    }

    interface Target {
        OutputStream stream() throws IOException;

        /** The bytes the closed file holds. */
        long size() throws IOException;

        /** Makes the file visible and says the name it ended up with. */
        String publish() throws IOException;

        String address();

        void delete();
    }

    /** A save that did not happen, with the reason in words for the person. */
    static final class Failed extends Exception {
        Failed(String reason) {
            super(reason);
        }
    }

    static final class Saved {
        final String name, address;

        Saved(String name, String address) {
            this.name = name;
            this.address = address;
        }
    }

    /** Left free beyond the file itself, so that saving does not fill the phone to the last byte. */
    private static final long MARGIN = 16 << 20;

    private static final class Open {
        Target target;
        OutputStream out;
        long expected, written;
    }

    private final Store store;
    private final Map<Integer, Open> open = new HashMap<>();
    private int handles;

    Saver(Store store) {
        this.store = store;
    }

    synchronized int open(String name, String type, long bytes) throws Failed {
        long free = store.free();
        if (bytes + MARGIN > free) {
            throw new Failed("There is not enough free space: the file needs " + megabytes(bytes) + " and the phone has " + megabytes(free) + ".");
        }
        Open save = new Open();
        save.expected = bytes;
        try {
            save.target = store.create(unused(clean(name)), type.isEmpty() ? "application/octet-stream" : type);
            save.out = save.target.stream();
        } catch (IOException | RuntimeException e) {
            discard(save);
            throw new Failed(reason(e));
        }
        open.put(++handles, save);
        return handles;
    }

    synchronized void write(int handle, byte[] piece) throws Failed {
        Open save = find(handle);
        try {
            save.out.write(piece);
            save.written += piece.length;
        } catch (IOException | RuntimeException e) {
            drop(handle);
            throw new Failed(reason(e));
        }
    }

    synchronized Saved close(int handle) throws Failed {
        Open save = find(handle);
        try {
            save.out.close();
            long size = save.target.size();
            if (save.written != save.expected || size != save.expected) {
                drop(handle);
                throw new Failed("The saved file came out " + size + " bytes long instead of " + save.expected + ", so it was deleted.");
            }
            String name = save.target.publish();
            open.remove(handle);
            return new Saved(name, save.target.address());
        } catch (IOException | RuntimeException e) {
            drop(handle);
            throw new Failed(reason(e));
        }
    }

    /** Gives a save up and removes what there is of it. */
    synchronized void cancel(int handle) {
        drop(handle);
    }

    synchronized void cancelAll() {
        for (Integer handle : open.keySet().toArray(new Integer[0])) drop(handle);
    }

    private Open find(int handle) throws Failed {
        Open save = open.get(handle);
        if (save == null) throw new Failed("The save was given up.");
        return save;
    }

    private void drop(int handle) {
        Open save = open.remove(handle);
        if (save != null) discard(save);
    }

    private static void discard(Open save) {
        try {
            if (save.out != null) save.out.close();
        } catch (IOException ignored) {
            // The file is deleted next in any case.
        }
        if (save.target != null) save.target.delete();
    }

    /** `name`, or `name (2)` and so on where a file of that name is already there. */
    private String unused(String name) {
        int dot = name.lastIndexOf('.');
        String stem = dot > 0 ? name.substring(0, dot) : name, end = dot > 0 ? name.substring(dot) : "";
        String next = name;
        for (int n = 2; store.taken(next); n++) next = stem + " (" + n + ")" + end;
        return next;
    }

    static String clean(String name) {
        String cleaned = name.replaceAll("[/\\\\:*?\"<>|\\p{Cntrl}]", "_").trim();
        if (cleaned.startsWith(".")) cleaned = "_" + cleaned.substring(1);
        return cleaned.isEmpty() ? "Spatial Lab file" : cleaned;
    }

    private String reason(Exception e) {
        String message = String.valueOf(e.getMessage());
        if (message.contains("ENOSPC") || store.free() < MARGIN) return "The phone ran out of space.";
        return "The phone could not write the file: " + message;
    }

    private static String megabytes(long bytes) {
        return (bytes + 999_999) / 1_000_000 + " MB";
    }
}
