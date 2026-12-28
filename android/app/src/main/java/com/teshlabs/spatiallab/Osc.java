package com.teshlabs.spatiallab;

import java.io.IOException;
import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.util.Arrays;
import java.util.function.Consumer;

/** Listens for Open Sound Control packets while the app asks for them, and hands each one on. */
final class Osc {
    private final Consumer<byte[]> to;
    private DatagramSocket socket;

    Osc(Consumer<byte[]> to) {
        this.to = to;
    }

    /** Listens on the port, in place of any it had. Returns why not, or an empty string. */
    synchronized String listen(int port) {
        stop();
        if (port < 1024 || port > 65535) return "choose a port from 1024 to 65535";
        try {
            socket = new DatagramSocket(port);
        } catch (IOException error) {
            return "port " + port + " could not be opened: " + error.getMessage();
        }
        final DatagramSocket open = socket;
        Thread reader = new Thread(() -> {
            byte[] buffer = new byte[2048];
            while (!open.isClosed()) {
                DatagramPacket packet = new DatagramPacket(buffer, buffer.length);
                try {
                    open.receive(packet);
                } catch (IOException error) {
                    return;   // closed, or the network went
                }
                to.accept(Arrays.copyOf(buffer, packet.getLength()));
            }
        }, "osc");
        reader.setDaemon(true);
        reader.start();
        return "";
    }

    synchronized void stop() {
        if (socket != null) socket.close();
        socket = null;
    }
}
