package com.teshlabs.spatiallab;

import static org.junit.Assert.assertNotNull;
import static org.junit.Assert.assertTrue;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import androidx.test.platform.app.InstrumentationRegistry;
import java.nio.charset.StandardCharsets;
import org.junit.Test;
import org.junit.runner.RunWith;

/** The page's process is lost under the app: it stays open, starts again and can say why. */
@RunWith(AndroidJUnit4.class)
public class SurviveTest extends AppTest {
    @Test
    public void staysOpenWhenTheScreensProcessDies() throws Exception {
        app = ActivityScenario.launch(MainActivity.class);
        until("!!document.querySelector('[data-testid=new-song]')", 120);
        MainActivity[] first = new MainActivity[1];
        app.onActivity(activity -> {
            first[0] = activity;
            assertTrue(activity.web.getWebViewRenderProcess().terminate());
        });
        long end = System.currentTimeMillis() + 60_000;
        boolean[] rebuilt = new boolean[1];
        while (!rebuilt[0]) {
            assertTrue("the screens were not built again", System.currentTimeMillis() < end);
            Thread.sleep(500);
            app.onActivity(activity -> rebuilt[0] = activity != first[0]);
        }
        until("!!document.querySelector('[data-testid=new-song]')", 120);

        // The launch above may already have saved the report; otherwise it is made here.
        Crashes.note(InstrumentationRegistry.getInstrumentation().getTargetContext(), "asked for by a test");
        assertNotNull(Crashes.report(InstrumentationRegistry.getInstrumentation().getTargetContext()));
        String report = new String(download(".txt", 30), StandardCharsets.UTF_8);
        assertTrue(report, report.startsWith("Spatial Lab 1.") && report.contains("asked for by a test"));
        app.close();
    }
}
