# The Android signing key

An installed app takes an update only if it is signed with the same key. CI reads it from the
repository secret `ANDROID_KEYSTORE_BASE64`: a keystore made with `keytool` (alias
`androiddebugkey`, store and key password `android`), in base64. Add it under Settings, Secrets
and variables, Actions. Keep a copy somewhere safe; never commit it.

If the key changes, the app already on a phone cannot be updated: remove it and install again.
Songs are removed with it, so export first.
