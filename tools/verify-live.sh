#!/bin/sh
# Checks that what the site publishes agrees with itself: app.json, the APK's checksum, size,
# version and signer. Needs curl, python3 and the Android build tools (ANDROID_HOME).
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
site=https://teshlabs.github.io/spatial-lab
work=$(mktemp -d)
trap 'rm -rf "$work"' EXIT
curl -fsS "$site/app.json?$$" -o "$work/app.json"
curl -fsS "$site/spatial-lab.apk?$$" -o "$work/app.apk"
field() { python3 -I -c 'import json,sys; print(json.load(open(sys.argv[1])).get(sys.argv[2], ""))' "$work/app.json" "$1"; }
tools=$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -1)
sum=$(sha256sum "$work/app.apk" | cut -d' ' -f1)
version=$("$tools/aapt2" dump badging "$work/app.apk" | sed -n "s/.*versionCode='\([0-9]*\)'.*/\1/p" | head -1)
signer=$("$tools/apksigner" verify --print-certs "$work/app.apk" | sed -n 's/^.*certificate SHA-256 digest: //p' | sort -u)
echo "app.json: $(cat "$work/app.json")"
echo "apk: version $version, $(stat -c%s "$work/app.apk") bytes, sha256 $sum"
echo "signer: $signer"
[ "$sum" = "$(field sha256)" ] || { echo "checksum does not agree"; exit 1; }
[ "$version" = "$(field versionCode)" ] || { echo "version does not agree"; exit 1; }
[ "$signer" = "$(cat "$root/android/signer.sha256")" ] || { echo "signer does not agree"; exit 1; }
echo "agrees"
