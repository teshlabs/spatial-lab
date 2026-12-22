#!/bin/sh
# Replaces the gh-pages branch with the built site, as one commit so the branch never grows.
# Usage: tools/publish.sh <folder> <message>
set -eu
site=$(cd "$1" && pwd)
remote=$(git remote get-url origin)
auth=$(git config --get-regexp 'http\..*\.extraheader' | head -1 || true)
work=$(mktemp -d)
cp -r "$site/." "$work"
touch "$work/.nojekyll"
cd "$work"
git init -q -b gh-pages
git config user.name "Daniel Olumide Omotesho"
git config user.email "250134637+danielomoteshohacks@users.noreply.github.com"
git config commit.gpgsign false
[ -z "$auth" ] || git config "${auth%% *}" "${auth#* }"
git add -A
git commit -qm "$2"
git push -qf "$remote" gh-pages
rm -rf "$work"
