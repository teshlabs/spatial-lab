#!/bin/sh
# Everything CI runs, in one go. Needs cmake, emcc and the app's packages installed.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
cmake -S "$root/engine" -B "$root/build" > /dev/null
cmake --build "$root/build" -j
ctest --test-dir "$root/build" --output-on-failure
"$root/build/bench" 2000
"$root/tools/build-engine.sh"
cd "$root/app"
npm run check
npm test
npm run build
npm run e2e
