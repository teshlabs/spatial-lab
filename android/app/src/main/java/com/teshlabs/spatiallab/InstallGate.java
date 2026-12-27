package com.teshlabs.spatiallab;

/**
 * When a downloaded update may go in. Installing closes the app, so it never does while anything
 * is playing, loading, saving or rendering, whether the app is on screen or not.
 */
final class InstallGate {
    boolean ready;
    /** The person tapped Install: it goes in as soon as nothing is in the way. */
    boolean asked;
    /** The last attempt failed. Only the person starts another. */
    boolean failed;
    boolean visible = true;
    /** Whether Android will take the update without asking the person. */
    boolean silent;
    boolean playing;
    /** A file is being picked or a file is being handed to another app. */
    boolean away;
    /** What the page says it is doing: loading, saving, rendering or recording. */
    boolean working;

    synchronized boolean busy() {
        return playing || away || working;
    }

    /** Whether to start installing now. */
    synchronized boolean due() {
        if (!ready || busy()) return false;
        return asked || (!visible && silent && !failed);
    }
}
