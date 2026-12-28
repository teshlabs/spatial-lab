package com.teshlabs.spatiallab;

import android.content.ContentResolver;
import android.content.Context;
import android.database.Cursor;
import android.net.Uri;
import android.provider.DocumentsContract;
import android.provider.DocumentsContract.Document;
import java.io.IOException;
import java.io.OutputStream;

/** A folder picked with Android's own picker, through its document provider. */
final class Documents implements Folder.Tree {
    private final ContentResolver files;
    private final Uri tree;

    Documents(Context context, Uri tree) {
        files = context.getContentResolver();
        this.tree = tree;
    }

    private Uri folder() {
        return DocumentsContract.buildDocumentUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
    }

    /** The folder's name as its provider shows it, or null when it can no longer be reached. */
    String name() {
        try (Cursor cursor = files.query(folder(), new String[] {Document.COLUMN_DISPLAY_NAME}, null, null, null)) {
            return cursor != null && cursor.moveToFirst() ? cursor.getString(0) : null;
        } catch (RuntimeException e) {
            return null;
        }
    }

    @Override
    public String create(String name, String type) throws IOException {
        // A general type, or the provider may add an extension of its own to the name.
        Uri made = DocumentsContract.createDocument(files, folder(), "application/octet-stream", name);
        if (made == null) throw new IOException("the folder would not take a new file");
        return made.toString();
    }

    @Override
    public String find(String name) throws IOException {
        Uri children = DocumentsContract.buildChildDocumentsUriUsingTree(tree, DocumentsContract.getTreeDocumentId(tree));
        String[] columns = {Document.COLUMN_DOCUMENT_ID, Document.COLUMN_DISPLAY_NAME};
        try (Cursor cursor = files.query(children, columns, null, null, null)) {
            if (cursor == null) throw new IOException("the folder can no longer be read");
            while (cursor.moveToNext()) {
                if (name.equals(cursor.getString(1))) return DocumentsContract.buildDocumentUriUsingTree(tree, cursor.getString(0)).toString();
            }
        }
        return null;
    }

    @Override
    public OutputStream write(String address) throws IOException {
        OutputStream out = files.openOutputStream(Uri.parse(address), "wt");
        if (out == null) throw new IOException("the file would not open");
        return out;
    }

    @Override
    public long size(String address) throws IOException {
        try (Cursor cursor = files.query(Uri.parse(address), new String[] {Document.COLUMN_SIZE}, null, null, null)) {
            if (cursor == null || !cursor.moveToFirst()) throw new IOException("the file cannot be read back");
            return cursor.getLong(0);
        }
    }

    @Override
    public String rename(String address, String name) throws IOException {
        Uri renamed = DocumentsContract.renameDocument(files, Uri.parse(address), name);
        return renamed == null ? address : renamed.toString();
    }

    @Override
    public void delete(String address) {
        try {
            DocumentsContract.deleteDocument(files, Uri.parse(address));
        } catch (IOException | RuntimeException ignored) {
            // Gone already, or the folder is.
        }
    }
}
