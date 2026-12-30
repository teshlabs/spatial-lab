package com.teshlabs.spatiallab;

import android.Manifest;
import android.app.Activity;
import android.app.AlertDialog;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.PackageManager;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.view.ViewGroup;
import android.view.WindowInsets;
import android.view.WindowInsetsController;
import android.view.WindowManager;
import android.webkit.PermissionRequest;
import android.webkit.RenderProcessGoneDetail;
import android.webkit.ValueCallback;
import android.webkit.WebChromeClient;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.widget.Toast;
import android.window.OnBackInvokedDispatcher;
import java.io.ByteArrayInputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.IOException;
import java.io.InputStream;
import java.util.Arrays;
import java.util.HashMap;
import java.util.Map;

/** The web screens in a WebView, served from inside the app, over the native engine. */
public class MainActivity extends Activity implements Bridge.Stream {
    /** The app's own address, which nothing else answers to: the page is never given the network. */
    static final String HOME = "https://app.spatiallab.invalid/";
    private static final int CHOOSE = 1;
    private static final int MICROPHONE = 2;
    private static final int FOLDER = 3;
    private PermissionRequest microphone;

    WebView web;
    /** The question asked before closing, while it is up. */
    AlertDialog leaving;
    private ValueCallback<Uri[]> chosen;
    private MediaSession session;
    private AudioFocusRequest focus;
    private Updater updater;
    private final Osc osc = new Osc(packet -> heard("osc", packet));
    private Midi midi;
    Imports imports;

    private final BroadcastReceiver unplugged = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            tell("spatial-pause");
        }
    };

    @Override
    protected void onCreate(Bundle saved) {
        super.onCreate(saved);
        Crashes.watch(this);
        new Thread(() -> {
            String report = Crashes.report(getApplicationContext());
            if (report == null) return;
            runOnUiThread(() -> Toast.makeText(this, "Spatial Lab closed by itself before. \"" + report
                    + "\" in Downloads says why.", Toast.LENGTH_LONG).show());
        }, "crash report").start();
        web = new WebView(this);
        WebSettings settings = web.getSettings();
        settings.setJavaScriptEnabled(true);
        settings.setDomStorageEnabled(true);
        settings.setMediaPlaybackRequiresUserGesture(false);
        settings.setAllowFileAccess(false);
        settings.setAllowContentAccess(false);
        // The page does the rendering, so its process stays important when the screen is put away.
        web.setRendererPriorityPolicy(WebView.RENDERER_PRIORITY_IMPORTANT, false);
        RenderService.cancelled = () -> tell("spatial-cancel-render");
        updater = new Updater(this, () -> tell("spatial-update"));
        imports = new Imports(this);
        midi = new Midi(this, bytes -> heard("midi", bytes));
        web.addJavascriptInterface(new Bridge(this, this, updater, imports, osc, midi), "SpatialNative");
        web.setWebViewClient(new WebViewClient() {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                return serve(request.getUrl());
            }

            // The page's process can be taken for memory, or fail. Unhandled, Android closes the
            // whole app; instead the screens are built again over the song as it was saved.
            @Override
            public boolean onRenderProcessGone(WebView view, RenderProcessGoneDetail detail) {
                Crashes.note(getApplicationContext(), "The screen's process " + (detail.didCrash() ? "failed" : "was taken for memory"));
                RenderService.stop(MainActivity.this);
                ((ViewGroup) view.getParent()).removeView(view);
                view.destroy();
                Toast.makeText(MainActivity.this, "Spatial Lab ran out of memory or failed, and has started again.", Toast.LENGTH_LONG).show();
                recreate();
                return true;
            }

            @Override
            public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !request.getUrl().toString().startsWith(HOME);
            }
        });
        web.setWebChromeClient(new WebChromeClient() {
            // The page asks for the microphone when Record is pressed: Android is asked then.
            @Override
            public void onPermissionRequest(PermissionRequest request) {
                if (!Arrays.asList(request.getResources()).contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE)
                        || !request.getOrigin().toString().startsWith(HOME)) {
                    request.deny();
                } else if (checkSelfPermission(Manifest.permission.RECORD_AUDIO) == PackageManager.PERMISSION_GRANTED) {
                    request.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
                } else {
                    if (microphone != null) microphone.deny();
                    microphone = request;
                    updater.away(true);
                    requestPermissions(new String[] {Manifest.permission.RECORD_AUDIO}, MICROPHONE);
                }
            }

            @Override
            public boolean onShowFileChooser(WebView view, ValueCallback<Uri[]> callback, FileChooserParams params) {
                if (chosen != null) chosen.onReceiveValue(null);
                chosen = callback;
                updater.away(true);
                Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT)
                        .addCategory(Intent.CATEGORY_OPENABLE)
                        .setType("*/*")
                        .putExtra(Intent.EXTRA_ALLOW_MULTIPLE, params.getMode() == FileChooserParams.MODE_OPEN_MULTIPLE);
                startActivityForResult(intent, CHOOSE);
                return true;
            }
        });
        setContentView(web);

        AudioAttributes music = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build();
        focus = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(music)
                .setOnAudioFocusChangeListener(change -> {
                    if (change == AudioManager.AUDIOFOCUS_LOSS || change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT) {
                        tell("spatial-pause");
                    }
                })
                .build();
        session = new MediaSession(this, "Spatial Lab");
        session.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                tell("spatial-toggle");
            }

            @Override
            public void onPause() {
                tell("spatial-pause");
            }
        });
        state(false);
        session.setActive(true);
        PlaybackService.session = session.getSessionToken();
        PlaybackService.toggled = () -> tell("spatial-toggle");
        registerReceiver(unplugged, new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY));

        // The Back gesture of Android 13 and later; earlier ones come to onBackPressed.
        if (Build.VERSION.SDK_INT >= 33) {
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(OnBackInvokedDispatcher.PRIORITY_DEFAULT, this::back);
        }

        web.loadUrl(HOME + "index.html");
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        back();
    }

    /**
     * One step back, as in any app: to the page before if another has taken the app's place, then
     * through the app's own sheets and screens (app/src/back.ts), and at the last of them a
     * question before it closes.
     */
    void back() {
        String at = web.getUrl();
        if (at != null && !at.equals(HOME + "index.html") && web.canGoBack()) {
            web.goBack();
            return;
        }
        web.evaluateJavascript("!!(window.spatialBack && window.spatialBack())", stepped -> {
            if (!"true".equals(stepped)) askToLeave();
        });
    }

    private void askToLeave() {
        if (isFinishing() || (leaving != null && leaving.isShowing())) return;
        leaving = new AlertDialog.Builder(this, android.R.style.Theme_DeviceDefault_Dialog_Alert)
                .setMessage("Do you want to exit Spatial Lab?")
                .setPositiveButton("Yes", (dialog, which) -> leave())
                .setNegativeButton("No", null)
                .show();
    }

    private void leave() {
        // A render goes on only while the page that makes it stands: it is put away, not closed.
        if (RenderService.running()) {
            Toast.makeText(this, "Spatial Lab is still rendering, and carries on in the background.", Toast.LENGTH_LONG).show();
            moveTaskToBack(true);
        } else {
            finish();
        }
    }

    /** A file of the web build from the app's assets. */
    private WebResourceResponse serve(Uri url) {
        if (!url.toString().startsWith(HOME)) return missing();
        String path = url.getPath() == null ? "" : url.getPath().substring(1);
        if (path.isEmpty()) path = "index.html";
        if (path.startsWith("stored/")) return recording(path.substring(7), url);
        if (path.startsWith("renders/")) return rendered(path.substring(8));
        String type = path.endsWith(".html") ? "text/html"
                : path.endsWith(".js") ? "text/javascript"
                : path.endsWith(".css") ? "text/css"
                : path.endsWith(".wasm") ? "application/wasm"
                : path.endsWith(".json") || path.endsWith(".webmanifest") ? "application/json"
                : path.endsWith(".svg") ? "image/svg+xml"
                : path.endsWith(".png") ? "image/png"
                : path.endsWith(".webp") ? "image/webp"
                : path.endsWith(".woff2") ? "font/woff2"
                : path.endsWith(".txt") ? "text/plain"
                : "application/octet-stream";
        try {
            Map<String, String> headers = new HashMap<>();
            headers.put("Cross-Origin-Opener-Policy", "same-origin");
            headers.put("Cross-Origin-Embedder-Policy", "require-corp");
            return new WebResourceResponse(type, type.startsWith("text/") ? "utf-8" : null, 200, "OK", headers, getAssets().open(path));
        } catch (IOException e) {
            return missing();
        }
    }

    /** An imported recording, or the part of it from byte `from` to `to` of its float form. */
    private WebResourceResponse recording(String name, Uri url) {
        File file = new File(imports.folder(), name);
        if (!name.matches("[A-Za-z0-9-]{1,64}\\.(s16|s24|f32|u8)") || !file.isFile()) return missing();
        Map<String, String> headers = new HashMap<>();
        headers.put("Cross-Origin-Resource-Policy", "same-origin");
        headers.put("Cache-Control", "no-store");
        InputStream body;
        if (name.endsWith(".u8")) {
            try {
                body = new FileInputStream(file);
            } catch (IOException e) {
                return missing();
            }
        } else {
            String from = url.getQueryParameter("from"), to = url.getQueryParameter("to");
            if (from == null || to == null) return missing();
            body = new ByteArrayInputStream(Native.readStored(file.getAbsolutePath(), Long.parseLong(from), Long.parseLong(to)));
        }
        return new WebResourceResponse("application/octet-stream", null, 200, "OK", headers, body);
    }

    private WebResourceResponse rendered(String name) {
        File file = new File(Bridge.renders(this), name);
        if (!name.matches("[a-z]{1,16}\\.wav") || !file.isFile()) return missing();
        Map<String, String> headers = new HashMap<>();
        headers.put("Cache-Control", "no-store");
        headers.put("Cross-Origin-Resource-Policy", "same-origin");
        headers.put("Content-Length", Long.toString(file.length()));
        try {
            return new WebResourceResponse("audio/wav", null, 200, "OK", headers, new FileInputStream(file));
        } catch (IOException e) {
            return missing();
        }
    }

    private static WebResourceResponse missing() {
        return new WebResourceResponse("text/plain", "utf-8", 404, "Not found", new HashMap<>(), new ByteArrayInputStream(new byte[0]));
    }

    /** Hands an OSC packet or a run of MIDI bytes to the page, in base64. */
    private void heard(String kind, byte[] packet) {
        String text = android.util.Base64.encodeToString(packet, android.util.Base64.NO_WRAP);
        runOnUiThread(() -> web.evaluateJavascript("window.dispatchEvent(new CustomEvent('" + kind + "',{detail:'" + text + "'}))", null));
    }

    private void tell(String event) {
        runOnUiThread(() -> web.evaluateJavascript("window.dispatchEvent(new Event('" + event + "'))", null));
    }

    private void state(boolean playing) {
        session.setPlaybackState(new PlaybackState.Builder()
                .setActions(PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE | PlaybackState.ACTION_PLAY_PAUSE)
                .setState(playing ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                        PlaybackState.PLAYBACK_POSITION_UNKNOWN, 1)
                .build());
    }

    @Override
    public void started() {
        updater.playing(true);
        getSystemService(AudioManager.class).requestAudioFocus(focus);
        runOnUiThread(() -> {
            state(true);
            PlaybackService.show(this, true);
        });
    }

    @Override
    public void rendering(String title, int percent) {
        if (title.isEmpty()) {
            RenderService.stop(this);
            return;
        }
        // The notification needs leave from Android 13; asked at the first render, once.
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED
                && !getPreferences(MODE_PRIVATE).getBoolean("asked-notifications", false)) {
            getPreferences(MODE_PRIVATE).edit().putBoolean("asked-notifications", true).apply();
            runOnUiThread(() -> requestPermissions(new String[] {Manifest.permission.POST_NOTIFICATIONS}, 0));
        }
        RenderService.show(this, title, percent);
    }

    @Override
    public void chooseFolder() {
        runOnUiThread(() -> {
            updater.away(true);
            startActivityForResult(new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE), FOLDER);
        });
    }

    @Override
    public void awake(boolean on) {
        runOnUiThread(() -> {
            if (on) getWindow().addFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
            else getWindow().clearFlags(WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON);
        });
    }

    @Override
    public void stopped() {
        updater.playing(false);
        getSystemService(AudioManager.class).abandonAudioFocusRequest(focus);
        runOnUiThread(() -> {
            state(false);
            PlaybackService.show(this, false);
        });
    }

    @Override
    public void onRequestPermissionsResult(int request, String[] permissions, int[] results) {
        if (request != MICROPHONE || microphone == null) return;
        if (results.length > 0 && results[0] == PackageManager.PERMISSION_GRANTED) {
            microphone.grant(new String[] {PermissionRequest.RESOURCE_AUDIO_CAPTURE});
        } else {
            microphone.deny();
        }
        microphone = null;
        if (chosen == null) updater.away(false);
    }

    @Override
    protected void onActivityResult(int request, int result, Intent data) {
        if (request == FOLDER) {
            updater.away(false);
            if (result != RESULT_OK || data == null || data.getData() == null) return;
            // Kept, so that the folder is still ours after the app is closed.
            getContentResolver().takePersistableUriPermission(data.getData(),
                    Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION);
            getSharedPreferences("backup", MODE_PRIVATE).edit().putString("folder", data.getData().toString()).apply();
            tell("spatial-backup");
            return;
        }
        if (request != CHOOSE || chosen == null) return;
        Uri[] files = null;
        if (result == RESULT_OK && data != null) {
            if (data.getClipData() != null) {
                files = new Uri[data.getClipData().getItemCount()];
                for (int i = 0; i < files.length; i++) files[i] = data.getClipData().getItemAt(i).getUri();
            } else if (data.getData() != null) {
                files = new Uri[] {data.getData()};
            }
        }
        imports.picked(files);
        chosen.onReceiveValue(files);
        chosen = null;
        updater.away(false);
    }

    /** The whole screen is the app's. */
    @Override
    public void onWindowFocusChanged(boolean focused) {
        super.onWindowFocusChanged(focused);
        WindowInsetsController insets = web.getWindowInsetsController();
        if (!focused || insets == null) return;
        insets.setSystemBarsBehavior(WindowInsetsController.BEHAVIOR_SHOW_TRANSIENT_BARS_BY_SWIPE);
        insets.hide(WindowInsets.Type.systemBars());
    }

    @Override
    protected void onResume() {
        super.onResume();
        if (chosen == null) updater.away(false);
        updater.visible(true);
    }

    /** Put away with nothing under way is when an update can go in without being in the way. */
    @Override
    protected void onStop() {
        super.onStop();
        updater.visible(false);
    }

    @Override
    protected void onDestroy() {
        updater.close();
        osc.stop();
        if (midi != null) midi.stop();
        RenderService.cancelled = null;
        RenderService.stop(this);
        PlaybackService.toggled = null;
        PlaybackService.stop(this);
        imports.close();
        unregisterReceiver(unplugged);
        Native.stop();
        session.release();
        web.destroy();
        super.onDestroy();
    }
}
