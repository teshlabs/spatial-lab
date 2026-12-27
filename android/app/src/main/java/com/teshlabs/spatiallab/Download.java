package com.teshlabs.spatiallab;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.security.MessageDigest;
import java.security.NoSuchAlgorithmException;

/**
 * Fetches one file of a known checksum. What has arrived is kept under the checksum's name, so a
 * broken download carries on from where it stopped, and one for another build is never mixed in.
 */
final class Download {
    /** A stream of the file from a given byte, or from the start where the server will not resume. */
    interface Source {
        Answer open(long from) throws IOException;
    }

    static final class Answer {
        final InputStream body;
        final boolean resumed;

        Answer(InputStream body, boolean resumed) {
            this.body = body;
            this.resumed = resumed;
        }
    }

    /** Asked between pieces whether to go on, and told how much is in. */
    interface Watch {
        boolean goOn(long bytes);
    }

    /** Thrown when the watch says to stop. What has arrived is kept. */
    static final class Stopped extends IOException {
        Stopped() {
            super("stopped");
        }
    }

    private Download() {}

    /** The whole, checked file in `folder`. */
    static File fetch(File folder, String sha256, Source source, Watch watch) throws IOException {
        if (!sha256.matches("[0-9a-f]{64}")) throw new IOException("the checksum is not one");
        File whole = new File(folder, "update-" + sha256 + ".apk");
        File part = new File(folder, "update-" + sha256 + ".part");
        clear(folder, whole.getName(), part.getName());
        if (whole.isFile()) {
            if (sha256.equals(sum(whole))) return whole;
            delete(whole);
        }
        long have = part.length();
        if (have > 0 && sha256.equals(sum(part))) return finish(part, whole);
        Answer answer = source.open(have);
        try (InputStream in = answer.body; OutputStream out = new FileOutputStream(part, answer.resumed)) {
            long at = answer.resumed ? have : 0;
            byte[] piece = new byte[65536];
            for (int n; (n = in.read(piece)) > 0; ) {
                out.write(piece, 0, n);
                at += n;
                if (!watch.goOn(at)) throw new Stopped();
            }
        }
        if (!sha256.equals(sum(part))) {
            // A publish half done, or damaged bytes: start again next time.
            delete(part);
            throw new IOException("the download does not match its checksum");
        }
        return finish(part, whole);
    }

    /** Removes every download in the folder but the named ones. */
    static void clear(File folder, String... keep) {
        File[] files = folder.listFiles();
        if (files == null) return;
        next:
        for (File file : files) {
            String name = file.getName();
            if (!name.startsWith("update")) continue;
            for (String wanted : keep) if (name.equals(wanted)) continue next;
            delete(file);
        }
    }

    private static File finish(File part, File whole) throws IOException {
        if (!part.renameTo(whole)) throw new IOException("the download could not be kept");
        return whole;
    }

    private static void delete(File file) {
        //noinspection ResultOfMethodCallIgnored
        file.delete();
    }

    static String sum(File file) throws IOException {
        try (InputStream in = new FileInputStream(file)) {
            MessageDigest digest = MessageDigest.getInstance("SHA-256");
            byte[] piece = new byte[65536];
            for (int n; (n = in.read(piece)) > 0; ) digest.update(piece, 0, n);
            StringBuilder hex = new StringBuilder();
            for (byte b : digest.digest()) hex.append(String.format("%02x", b & 255));
            return hex.toString();
        } catch (NoSuchAlgorithmException e) {
            throw new IOException(e);
        }
    }
}
