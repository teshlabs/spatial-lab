package com.teshlabs.spatiallab;

import static org.junit.Assert.assertFalse;

import android.content.DialogInterface;
import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import org.junit.Test;
import org.junit.runner.RunWith;

/** Back on a sheet shuts the sheet; on the home screen it asks before closing. */
@RunWith(AndroidJUnit4.class)
public class BackTest extends AppTest {
    @Test
    public void backStepsThroughTheAppAndAsksBeforeClosing() throws Exception {
        app = ActivityScenario.launch(MainActivity.class);
        until("!!document.querySelector('[data-testid=new-song]') && !!window.spatialBack", 120);

        click("Settings", "button");
        until("!!document.querySelector('dialog[open]')", 30);
        app.onActivity(MainActivity::back);
        until("!document.querySelector('dialog[open]')", 30);
        app.onActivity(activity -> assertFalse(activity.leaving != null && activity.leaving.isShowing()));

        app.onActivity(MainActivity::back);
        final boolean[] asked = {false};
        for (int tries = 0; tries < 100 && !asked[0]; tries++) {
            Thread.sleep(100);
            app.onActivity(activity -> asked[0] = activity.leaving != null && activity.leaving.isShowing());
        }
        if (!asked[0]) throw new AssertionError("Back on the home screen did not ask before closing");
        app.onActivity(activity -> activity.leaving.getButton(DialogInterface.BUTTON_NEGATIVE).performClick());
        app.onActivity(activity -> assertFalse(activity.isFinishing()));
        app.close();
    }
}
