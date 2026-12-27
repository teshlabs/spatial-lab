package com.teshlabs.spatiallab;

import static org.junit.Assert.assertFalse;
import static org.junit.Assert.assertTrue;

import org.junit.Test;

public class InstallGateTest {
    private static InstallGate putAway() {
        InstallGate gate = new InstallGate();
        gate.ready = true;
        gate.silent = true;
        gate.visible = false;
        return gate;
    }

    @Test
    public void goesInByItselfOnlyWhenPutAwayAndIdle() {
        assertTrue(putAway().due());
        InstallGate gate = putAway();
        gate.visible = true;
        assertFalse(gate.due());
        gate = putAway();
        gate.silent = false;
        assertFalse(gate.due());
        gate = putAway();
        gate.ready = false;
        assertFalse(gate.due());
    }

    @Test
    public void neverWhilePlayingPickingOrWorking() {
        for (int what = 0; what < 3; what++) {
            InstallGate gate = putAway();
            gate.playing = what == 0;
            gate.away = what == 1;
            gate.working = what == 2;
            assertFalse(gate.due());
            gate.asked = true;
            assertFalse("a tap does not cut work short", gate.due());
            gate.playing = gate.away = gate.working = false;
            assertTrue("and it goes in when the work is done", gate.due());
        }
    }

    @Test
    public void aFailureWaitsForThePerson() {
        InstallGate gate = putAway();
        gate.failed = true;
        assertFalse(gate.due());
        gate.asked = true;
        assertTrue(gate.due());
    }
}
