package com.teshlabs.spatiallab;

import android.content.Context;
import android.media.midi.MidiDevice;
import android.media.midi.MidiDeviceInfo;
import android.media.midi.MidiManager;
import android.media.midi.MidiOutputPort;
import android.media.midi.MidiReceiver;
import android.os.Handler;
import android.os.Looper;

import java.io.IOException;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.function.Consumer;

/** Hears every connected MIDI device while the app asks for them, those plugged in later too. */
final class Midi {
    private final Context context;
    private final Consumer<byte[]> to;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final List<MidiDevice> open = new ArrayList<>();
    private MidiManager.DeviceCallback watch;
    // Counts the times of listening, so that a device that opens after stop() is closed at once.
    private int turn;

    Midi(Context context, Consumer<byte[]> to) {
        this.context = context;
        this.to = to;
    }

    /** Returns why MIDI cannot be heard, or an empty string. */
    synchronized String listen() {
        stop();
        MidiManager manager = (MidiManager) context.getSystemService(Context.MIDI_SERVICE);
        if (manager == null) return "this phone has no MIDI";
        final int now = turn;
        watch = new MidiManager.DeviceCallback() {
            @Override
            public void onDeviceAdded(MidiDeviceInfo device) {
                hear(manager, device, now);
            }
        };
        manager.registerDeviceCallback(watch, main);
        for (MidiDeviceInfo device : manager.getDevices()) hear(manager, device, now);
        return "";
    }

    // A device's output ports are what it sends to us.
    private void hear(MidiManager manager, MidiDeviceInfo info, int now) {
        if (info.getOutputPortCount() == 0) return;
        manager.openDevice(info, device -> {
            synchronized (this) {
                if (device == null) return;
                if (now != turn) {
                    close(device);
                    return;
                }
                open.add(device);
                for (int i = 0; i < info.getOutputPortCount(); ++i) {
                    MidiOutputPort port = device.openOutputPort(i);
                    if (port == null) continue;
                    port.connect(new MidiReceiver() {
                        @Override
                        public void onSend(byte[] bytes, int offset, int count, long timestamp) {
                            to.accept(Arrays.copyOfRange(bytes, offset, offset + count));
                        }
                    });
                }
            }
        }, main);
    }

    private static void close(MidiDevice device) {
        try {
            device.close();
        } catch (IOException ignored) {
            // Unplugged already.
        }
    }

    synchronized void stop() {
        ++turn;
        MidiManager manager = (MidiManager) context.getSystemService(Context.MIDI_SERVICE);
        if (manager != null && watch != null) manager.unregisterDeviceCallback(watch);
        watch = null;
        for (MidiDevice device : open) close(device);
        open.clear();
    }
}
