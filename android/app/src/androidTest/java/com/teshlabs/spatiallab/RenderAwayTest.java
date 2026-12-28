package com.teshlabs.spatiallab;

import static org.junit.Assert.assertTrue;

import android.app.NotificationManager;
import android.os.ParcelFileDescriptor;
import android.service.notification.StatusBarNotification;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.io.IOException;
import java.io.InputStream;
import org.junit.Test;
import org.junit.runner.RunWith;

/** A render begun and left: home, screen off. It shows its notification and finishes. */
@RunWith(AndroidJUnit4.class)
public class RenderAwayTest extends AppTest {
    /** The stems of {@link AppTest#IMPORT} made a minute long, so the render takes a while. */
    private static final String LONG = IMPORT.replace("n = 5 * 48000", "n = 60 * 48000");

    @Test
    public void rendersWithTheScreenOff() throws Exception {
        shell("pm grant com.teshlabs.spatiallab android.permission.POST_NOTIFICATIONS");
        app = ActivityScenario.launch(MainActivity.class);
        until("!!document.querySelector('[data-testid=new-song]')", 120);
        js(LONG);
        until("!!document.querySelector('.load button.open:not([disabled])') && !document.querySelector('.load li.pending:not(.refused)')", 600);
        js("document.querySelector('.load button.open').click()");
        until("!!document.querySelector('[data-testid=timeline]')", 240);
        click("Render", "button.render");
        clickNamed("Render ADM BWF");
        NotificationManager notices = InstrumentationRegistry.getInstrumentation().getTargetContext().getSystemService(NotificationManager.class);
        try {
            long end = System.currentTimeMillis() + 60_000;
            while (!shown(notices)) assertTrue("no notification for the render", System.currentTimeMillis() < end);
            shell("input keyevent KEYCODE_HOME");
            shell("input keyevent KEYCODE_SLEEP");
            // An ADM file of a minute is too large to read into the test.
            assertTrue(saved(" ADM.wav", 600)[1] > 48000 * 3 * 60);
            end = System.currentTimeMillis() + 30_000;
            while (shown(notices)) {
                assertTrue("the notification stayed after the render", System.currentTimeMillis() < end);
                Thread.sleep(500);
            }
        } finally {
            shell("input keyevent KEYCODE_WAKEUP");
            shell("wm dismiss-keyguard");
        }
        app.close();
    }

    private static boolean shown(NotificationManager notices) {
        for (StatusBarNotification notice : notices.getActiveNotifications()) {
            if (notice.getId() == 2) return true;
        }
        return false;
    }

    private static void shell(String command) throws IOException, InterruptedException {
        ParcelFileDescriptor out = InstrumentationRegistry.getInstrumentation().getUiAutomation().executeShellCommand(command);
        try (InputStream in = new ParcelFileDescriptor.AutoCloseInputStream(out)) {
            while (in.read() >= 0) { }
        }
        Thread.sleep(500);
    }
}
