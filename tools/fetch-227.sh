#!/bin/sh
# Fetches the APK of version 227, the build that updates are tested from, to the given path. The
# site keeps a copy under that name; the first time, it comes from the run that built it.
# Needs gh with a token that may read the run, for that first time.
set -eu
out=$1
curl -fsS -o "$out" https://teshlabs.github.io/spatial-lab/spatial-lab-227.apk || {
    dir=$(mktemp -d)
    gh run download 51817022326 --repo "$GITHUB_REPOSITORY" -n apk -D "$dir"
    mv "$dir/spatial-lab.apk" "$out"
}
echo "1f21f5730e1a8b4dc5d7550bfff93444141983a02de3828715b75f3acf393797  $out" | sha256sum -c -
