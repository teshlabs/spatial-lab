package com.teshlabs.spatiallab;

/** The engine and its stream; see cpp/jni.cpp. */
final class Native {
    static {
        System.loadLibrary("spatial");
    }

    static native void create(String audioFolder, String importedFolder);
    /** A piece of the records; they are read once a piece says there is no more. */
    static native void send(byte[] records, boolean more);
    static native String poll();
    static native byte[] recent();
    static native String drawn();
    static native void start();
    static native void stop();
    static native double latency();
    /** The stream to the headphones as JSON: its buffer, rate and how often it has run dry. */
    static native String stream();
    /** Plays on that device with that many channels (device 0: the phone's choice); what it got. */
    static native int output(int device, int channels);
    static native float[] offline(String audioFolder, byte[] records, int frames);

    /** The import calls of jni.cpp. A handle is closed once, whatever became of it. */
    static native long importOpen(String base);

    static native void importClose(long handle);

    static native float importProgress(long handle);

    static native String importFile(long handle, int fd, boolean flac);

    static native String importBegin(long handle, int rate, int channels, int bits);

    static native String importPush(long handle, float[] samples, int frames);

    static native String importFinish(long handle);

    static native byte[] readStored(String path, long from, long to);

    /** The render calls of jni.cpp. A handle is closed once, finished or not. */
    static native long renderNew(String audioFolder, String importedFolder);

    static native void renderSend(long handle, byte[] records, boolean more);

    static native void renderStart(long handle, long frames, String path);

    static native boolean renderSurround(long handle, long frames, String spec, double gain,
            byte[] head, byte[] tail, String path);

    static native String renderPoll(long handle);

    static native void renderClose(long handle);

    private Native() {}
}
