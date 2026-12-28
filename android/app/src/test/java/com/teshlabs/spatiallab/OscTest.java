package com.teshlabs.spatiallab;

import static org.junit.Assert.assertArrayEquals;
import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertFalse;

import java.net.DatagramPacket;
import java.net.DatagramSocket;
import java.net.InetAddress;
import java.util.concurrent.LinkedBlockingQueue;
import java.util.concurrent.TimeUnit;
import org.junit.Test;

public class OscTest {
    @Test
    public void packetsArriveWholeAndStopWhenAsked() throws Exception {
        LinkedBlockingQueue<byte[]> got = new LinkedBlockingQueue<>();
        Osc osc = new Osc(got::add);
        int port;
        try (DatagramSocket free = new DatagramSocket(0)) {
            port = free.getLocalPort();
        }
        assertEquals("", osc.listen(port));
        byte[] sent = {47, 121, 0, 0, 44, 0, 0, 0};
        try (DatagramSocket from = new DatagramSocket()) {
            from.send(new DatagramPacket(sent, sent.length, InetAddress.getLoopbackAddress(), port));
        }
        assertArrayEquals(sent, got.poll(5, TimeUnit.SECONDS));
        osc.stop();
        // The port is free again at once.
        try (DatagramSocket again = new DatagramSocket(port)) {
            assertFalse(again.isClosed());
        }
    }

    @Test
    public void aPortThatCannotBeUsedIsSaid() {
        assertFalse(new Osc(packet -> {}).listen(80).isEmpty());
    }
}
