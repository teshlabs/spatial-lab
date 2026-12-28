package com.teshlabs.spatiallab;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.drawable.Icon;
import android.media.session.MediaSession;
import android.os.IBinder;

/**
 * Keeps the app alive while a song plays with the screen off or another app in front, and puts Play
 * and Pause on the lock screen. The sound itself is the app's engine; this only stands by it.
 */
public final class PlaybackService extends Service {
    private static final String CHANNEL = "playback";
    private static final String TOGGLE = "com.teshlabs.spatiallab.TOGGLE";
    private static final int ID = 3;

    /** The activity's session, and what a press of the button does. */
    static volatile MediaSession.Token session;
    static volatile Runnable toggled;
    private static volatile boolean running;

    static void show(Context context, boolean playing) {
        Intent intent = new Intent(context, PlaybackService.class).putExtra("playing", playing);
        if (running) {
            context.getSystemService(NotificationManager.class).notify(ID, notification(context, playing));
            return;
        }
        // Only a song that starts needs the service; one already paused has nothing to keep alive.
        if (!playing) return;
        try {
            context.startForegroundService(intent);
            running = true;
        } catch (IllegalStateException e) {
            // Android refuses to start one for an app in the background. The song plays on as
            // long as the phone lets it.
        }
    }

    static void stop(Context context) {
        running = false;
        context.stopService(new Intent(context, PlaybackService.class));
    }

    private static Notification notification(Context context, boolean playing) {
        context.getSystemService(NotificationManager.class)
                .createNotificationChannel(new NotificationChannel(CHANNEL, "Playback", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent toggle = PendingIntent.getService(context, 2,
                new Intent(context, PlaybackService.class).setAction(TOGGLE), PendingIntent.FLAG_IMMUTABLE);
        Notification.Action button = new Notification.Action.Builder(
                Icon.createWithResource(context, playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play),
                playing ? "Pause" : "Play", toggle).build();
        Notification.MediaStyle style = new Notification.MediaStyle().setShowActionsInCompactView(0);
        if (session != null) style.setMediaSession(session);
        return new Notification.Builder(context, CHANNEL)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setContentTitle("Spatial Lab")
                .setContentText(playing ? "Playing" : "Paused")
                .setStyle(style)
                .addAction(button)
                .setContentIntent(open)
                .setOnlyAlertOnce(true)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && TOGGLE.equals(intent.getAction())) {
            Runnable press = toggled;
            if (press != null) press.run();
            return START_NOT_STICKY;
        }
        boolean playing = intent == null || intent.getBooleanExtra("playing", true);
        startForeground(ID, notification(this, playing), ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
