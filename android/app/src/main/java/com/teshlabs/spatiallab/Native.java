package com.teshlabs.spatiallab;

/** The engine and its stream; see cpp/jni.cpp. */
final class Native {
    static {
        System.loadLibrary("spatial");
    }

    static native void create(String audioFolder);
    static native void send(byte[] records);
    static native String poll();
    static native byte[] recent();
    static native String drawn();
    static native void start();
    static native void stop();
    static native double latency();
    static native float[] offline(String audioFolder, byte[] records, int frames);

    private Native() {}
}
