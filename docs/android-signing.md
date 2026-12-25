# The Android signing key

An installed app takes an update only if it is signed with the same key. The fingerprint of that
key's certificate is in `android/signer.sha256`, and CI will not publish an APK signed with any
other.

The key itself was made by CI and is kept in its cache under `android-signing`. GitHub drops a
cache that nothing has read for seven days, so the workflow `keep-signing-key` reads it every few
days. GitHub stops scheduled workflows after sixty days without activity in a repository: after a
long pause, check that it is still running.

The repository secret `ANDROID_KEYSTORE_BASE64`, if set, is used instead: a keystore made with
`keytool` (alias `androiddebugkey`, store and key password `android`), in base64. Never commit it.

If the key is ever lost, the app on a phone cannot be updated: save each song to a session file,
remove the app, install the new one, put its fingerprint in `android/signer.sha256`, and open the
session files again.
