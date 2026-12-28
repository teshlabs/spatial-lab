package com.teshlabs.spatiallab;

import static org.junit.Assert.assertEquals;
import static org.junit.Assert.assertTrue;

import androidx.test.core.app.ActivityScenario;
import androidx.test.ext.junit.runners.AndroidJUnit4;
import java.nio.charset.StandardCharsets;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import org.junit.runner.RunWith;

/** The phone check in its quick form, run whole, and its report read back from Downloads. */
@RunWith(AndroidJUnit4.class)
public class PhoneCheckTest extends AppTest {
    @Test
    public void writesACompleteReport() throws Exception {
        app = ActivityScenario.launch(MainActivity.class);
        until("!!document.querySelector('[data-testid=new-song]')", 120);
        js("history.replaceState(null, '', '?phoneCheck=quick')");
        click("Phone check", "button");
        click("Start phone check", "button");
        until("!!document.querySelector('[data-testid=phone-report]')", 1200);
        JSONObject report = new JSONObject(new String(download(".json", 120), StandardCharsets.UTF_8));
        stage(report.getJSONArray("summary").toString(2));

        assertEquals("quick", report.getString("length"));
        assertEquals(report.toString(), 0, report.getJSONArray("problems").length());
        JSONObject load = report.getJSONObject("load");
        assertTrue(load.toString(), load.getDouble("seconds") > 0 && load.getDouble("oldSeconds") > 0);
        JSONArray renders = report.getJSONArray("renders");
        assertEquals(renders.toString(), 12, renders.length());
        assertEquals("binaural and stereo, the old way", renders.getJSONObject(0).getString("kind"));
        assertEquals("the app's engine and the web layer make files of one length",
                renders.getJSONObject(0).getLong("bytes"), renders.getJSONObject(1).getLong("bytes"));
        for (int i = 1; i < renders.length(); i++) {
            String kind = renders.getJSONObject(i - 1).getString("kind");
            if (i > 1 && kind.endsWith(", the old way")) {
                assertEquals(kind, renders.getJSONObject(i - 1).getLong("bytes"), renders.getJSONObject(i).getLong("bytes"));
            }
        }
        for (int i = 0; i < renders.length(); i++) {
            JSONObject render = renders.getJSONObject(i);
            assertTrue(render.toString(), !render.has("error") && render.getDouble("seconds") > 0 && render.getLong("bytes") > 0);
        }
        JSONObject playback = report.getJSONObject("playback");
        assertTrue(playback.toString(), playback.getDouble("seconds") >= 20);
        assertTrue(playback.toString(), playback.getInt("bufferFrames") > 0 && playback.getInt("burstFrames") > 0);
        assertTrue(playback.toString(), playback.getDouble("averageBlockMs") > 0);
        assertTrue(report.getJSONObject("memory").getInt("peakAppMb") > 0);
        assertTrue(report.getJSONObject("temperature").has("peakThermal"));
        assertTrue(report.getJSONObject("phone").getString("model").length() > 0);
        clickNamed("Back");
        until("!document.querySelector('[data-testid=phone-report]')", 60);
        assertEquals("the check's song is gone", "false",
                js("[...document.querySelectorAll('li')].some(l => l.textContent.includes('Phone check'))"));
        app.close();
    }
}
