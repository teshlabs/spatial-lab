package com.teshlabs.spatiallab;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;

/**
 * Stands by while a render is made, so that locking the phone or taking a call does not stop it:
 * a foreground service keeps the app running, a wake lock keeps the processor awake with the
 * screen off, and the notification shows how far it has come and offers to cancel. The render
 * itself is the page's (and stays so until it is native).
 */
public final class RenderService extends Service {
    private static final String CHANNEL = "renders";
    private static final String CANCEL = "com.teshlabs.spatiallab.CANCEL_RENDER";
    private static final int ID = 2;
    /** A render that runs this long has gone wrong; the lock is not held for ever. */
    private static final long LONGEST_MS = 2 * 60 * 60 * 1000L;

    /** Whether a render is under way. */
    static boolean running() {
        return running;
    }

    /** Told when the person presses Cancel on the notification. */
    static volatile Runnable cancelled;
    /** A start has been asked for and not given up. */
    private static volatile boolean running;
    /** Android has the notification: only then may the service be stopped from outside. */
    private static volatile boolean foreground;

    private PowerManager.WakeLock awake;

    /** Shows or updates the notification, starting the service for the first. */
    static synchronized void show(Context context, String title, int percent) {
        Intent intent = new Intent(context, RenderService.class).putExtra("title", title).putExtra("percent", percent);
        if (running) {
            context.getSystemService(NotificationManager.class).notify(ID, notification(context, title, percent));
            return;
        }
        try {
            context.startForegroundService(intent);
            running = true;
        } catch (RuntimeException e) {
            // Android refuses to start one for an app in the background. The render still runs
            // while the phone lets it, as before.
        }
    }

    static synchronized void stop(Context context) {
        running = false;
        // A service stopped before it has shown its notification closes the whole app. One still
        // starting stops itself once it has.
        if (foreground) context.stopService(new Intent(context, RenderService.class));
    }

    private static Notification notification(Context context, String title, int percent) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        manager.createNotificationChannel(new NotificationChannel(CHANNEL, "Renders", NotificationManager.IMPORTANCE_LOW));
        PendingIntent open = PendingIntent.getActivity(context, 0, new Intent(context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP), PendingIntent.FLAG_IMMUTABLE);
        PendingIntent cancel = PendingIntent.getService(context, 1,
                new Intent(context, RenderService.class).setAction(CANCEL), PendingIntent.FLAG_IMMUTABLE);
        return new Notification.Builder(context, CHANNEL)
                .setSmallIcon(R.drawable.notice)
                .setContentTitle(title)
                .setContentText(percent + "%")
                .setProgress(100, percent, false)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setContentIntent(open)
                .addAction(new Notification.Action.Builder(null, "Cancel", cancel).build())
                .build();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && CANCEL.equals(intent.getAction())) {
            Runnable tell = cancelled;
            if (tell != null) tell.run();
            running = false;
            stopSelf();
            return START_NOT_STICKY;
        }
        String title = intent == null ? "Rendering" : intent.getStringExtra("title");
        int percent = intent == null ? 0 : intent.getIntExtra("percent", 0);
        Notification shown = notification(this, title, percent);
        try {
            if (Build.VERSION.SDK_INT >= 35) startForeground(ID, shown, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROCESSING);
            else startForeground(ID, shown, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC);
        } catch (RuntimeException e) {
            // Refused, as when the day's allowance is used up. The render goes on without it.
            Crashes.note(this, "No render notification: " + e);
            running = false;
            stopSelf();
            return START_NOT_STICKY;
        }
        synchronized (RenderService.class) {
            foreground = true;
            if (!running) {
                stopSelf();
                return START_NOT_STICKY;
            }
        }
        if (awake == null) {
            awake = getSystemService(PowerManager.class).newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "spatiallab:render");
            awake.acquire(LONGEST_MS);
        }
        return START_NOT_STICKY;
    }

    /** Android 15 allows such a service six hours a day, and closes an app that stays on. */
    @Override
    public void onTimeout(int startId, int type) {
        stopSelf();
    }

    @Override
    public void onDestroy() {
        running = false;
        foreground = false;
        if (awake != null && awake.isHeld()) awake.release();
        super.onDestroy();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }
}
