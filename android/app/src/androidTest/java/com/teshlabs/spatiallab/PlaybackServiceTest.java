package com.teshlabs.spatiallab;

import static org.junit.Assert.assertTrue;

import android.app.Notification;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.media.session.MediaController;
import android.os.ParcelFileDescriptor;
import android.service.notification.StatusBarNotification;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.IOException;
import java.io.InputStream;
import org.junit.Test;
import org.junit.runner.RunWith;

/**
 * A song playing is stood by: home, screen off, and it is paused and started again from there, by
 * the lock screen's media session and by the notification's button.
 */
@RunWith(AndroidJUnit4.class)
public class PlaybackServiceTest extends AppTest {
    /** A minute, so that the song does not end while it is being watched. */
    private static final String LONG = IMPORT.replace("n = 5 * 48000", "n = 60 * 48000");

    @Test
    public void playsOnWithTheScreenOff() throws Exception {
        shell("pm grant com.teshlabs.spatiallab android.permission.POST_NOTIFICATIONS");
        app = ActivityScenario.launch(MainActivity.class);
        until("!!document.querySelector('[data-testid=new-song]')", 120);
        js(LONG);
        until("!!document.querySelector('.load button.open:not([disabled])') && !document.querySelector('.load li.pending:not(.refused)')", 600);
        js("document.querySelector('.load button.open').click()");
        until("!!document.querySelector('[data-testid=timeline]')", 240);
        clickNamed("Play");
        NotificationManager notices = InstrumentationRegistry.getInstrumentation().getTargetContext().getSystemService(NotificationManager.class);
        try {
            waitFor(notices, "Playing");
            shell("input keyevent KEYCODE_HOME");
            shell("input keyevent KEYCODE_SLEEP");
            Thread.sleep(5000);
            waitFor(notices, "Playing");
            // Not by a media key: which app one goes to is Android's choice, not this app's.
            new MediaController(InstrumentationRegistry.getInstrumentation().getTargetContext(), PlaybackService.session)
                    .getTransportControls().pause();
            waitFor(notices, "Paused");
            press(notices);
            waitFor(notices, "Playing");
        } finally {
            shell("input keyevent KEYCODE_WAKEUP");
            shell("wm dismiss-keyguard");
        }
        app.close();
    }

    private static void press(NotificationManager notices) throws PendingIntent.CanceledException {
        for (StatusBarNotification notice : notices.getActiveNotifications()) {
            if (notice.getId() == 3) notice.getNotification().actions[0].actionIntent.send();
        }
    }

    private static void waitFor(NotificationManager notices, String text) throws InterruptedException {
        long end = System.currentTimeMillis() + 60_000;
        while (true) {
            for (StatusBarNotification notice : notices.getActiveNotifications()) {
                if (notice.getId() == 3 && text.contentEquals(notice.getNotification().extras.getCharSequence(Notification.EXTRA_TEXT))) return;
            }
            assertTrue("the playback notification never said " + text, System.currentTimeMillis() < end);
            Thread.sleep(500);
        }
    }

    private static void shell(String command) throws IOException, InterruptedException {
        ParcelFileDescriptor out = InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(command);
        try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(out)) {
            while (in.read() >= 0) { }
        }
        Thread.sleep(500);
    }
}
