package com.teshlabs.spatiallab;

import android.content.ContentResolver;
import android.content.ContentUris;
import android.content.ContentValues;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.os.StatFs;
import android.provider.MediaStore;
import java.io.IOException;
import java.io.OutputStream;

/** The phone's Downloads folder, through MediaStore, which needs no permission for one's own files. */
final class Downloads implements Saver.Store {
    private final ContentResolver files;

    Downloads(Context context) {
        files = context.getContentResolver();
    }

    @Override
    public Saver.Target create(String name, String type) throws IOException {
        ContentValues values = new ContentValues();
        values.put(MediaStore.Downloads.DISPLAY_NAME, name);
        values.put(MediaStore.Downloads.MIME_TYPE, type);
        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS);
        // Hidden from every other app until it is published.
        values.put(MediaStore.Downloads.IS_PENDING, 1);
        Uri uri = files.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
        if (uri == null) throw new IOException("Downloads would not take a new file");
        return new Saver.Target() {
            @Override
            public OutputStream stream() throws IOException {
                OutputStream out = files.openOutputStream(uri, "w");
                if (out == null) throw new IOException("Downloads would not open the file");
                return out;
            }

            @Override
            public long size() throws IOException {
                try (ParcelFileDescriptor file = files.openFileDescriptor(uri, "r")) {
                    if (file == null) throw new IOException("the file cannot be read back");
                    return file.getStatSize();
                }
            }

            @Override
            public String publish() throws IOException {
                ContentValues done = new ContentValues();
                done.put(MediaStore.Downloads.IS_PENDING, 0);
                if (files.update(uri, done, null, null) != 1) throw new IOException("the file could not be published");
                try (Cursor found = files.query(uri, new String[] {MediaStore.Downloads.DISPLAY_NAME}, null, null, null)) {
                    return found != null && found.moveToFirst() ? found.getString(0) : name;
                }
            }

            @Override
            public String address() {
                return uri.toString();
            }

            @Override
            public void delete() {
                files.delete(uri, null, null);
            }
        };
    }

    @Override
    public boolean taken(String name) {
        try (Cursor found = files.query(MediaStore.Downloads.EXTERNAL_CONTENT_URI, new String[] {MediaStore.Downloads._ID},
                MediaStore.Downloads.DISPLAY_NAME + " = ?", new String[] {name}, null)) {
            return found != null && found.getCount() > 0;
        }
    }

    @Override
    public long free() {
        return new StatFs(Environment.getExternalStorageDirectory().getPath()).getAvailableBytes();
    }

    /** Removes files of this app's that a killed save left half written. */
    @SuppressWarnings("deprecation")
    void clearPending() {
        Uri downloads = MediaStore.Downloads.EXTERNAL_CONTENT_URI;
        String[] columns = {MediaStore.Downloads._ID};
        String pending = MediaStore.Downloads.IS_PENDING + " = 1";
        Cursor found;
        if (Build.VERSION.SDK_INT >= 30) {
            Bundle query = new Bundle();
            query.putInt(MediaStore.QUERY_ARG_MATCH_PENDING, MediaStore.MATCH_INCLUDE);
            query.putString(ContentResolver.QUERY_ARG_SQL_SELECTION, pending);
            found = files.query(downloads, columns, query, null);
        } else {
            found = files.query(MediaStore.setIncludePending(downloads), columns, pending, null, null);
        }
        if (found == null) return;
        try (Cursor rows = found) {
            while (rows.moveToNext()) {
                try {
                    files.delete(ContentUris.withAppendedId(downloads, rows.getLong(0)), null, null);
                } catch (SecurityException another) {
                    // Another app's unfinished file is none of ours.
                }
            }
        }
    }
}
