#!/bin/sh
# Builds the engine to WebAssembly and copies the filters, the heads and their licences into the app.
# Needs emcc (Emscripten 7.0.5) on the PATH.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
out="$root/app/public"
mkdir -p "$out/filters"
cp "$root"/third_party/obr/*.wav "$root"/third_party/obr/NOTES.md "$out/filters/"
# The patent licence must travel with every copy of the renderer's work.
cp "$root/third_party/obr/LICENSE" "$out/filters/LICENSE.txt"
cp "$root/third_party/obr/PATENTS" "$out/filters/PATENTS.txt"
mkdir -p "$out/heads"
cp "$root"/third_party/sadie/*.s16 "$root"/third_party/sadie/*.f32 "$root"/third_party/sadie/heads.json \
  "$root"/third_party/sadie/SOURCE.txt "$root"/third_party/sadie/SADIE-LICENSE.txt "$out/heads/"
em++ "$root/engine/wasm/api.cpp" "$root/engine/engine.cpp" -o "$out/engine.wasm" \
  -std=c++17 -O3 -msimd128 -fno-exceptions -fno-rtti -Wall -Wextra -Werror \
  --no-entry -sSTANDALONE_WASM -sFILESYSTEM=0 \
  -sINITIAL_MEMORY=134217728 -sSTACK_SIZE=262144
# Stretch and pitch for the clip editor, apart from the engine so that its memory can grow.
em++ "$root/engine/offline/api.cpp" -o "$out/stretch.wasm" \
  -std=c++17 -O3 -msimd128 -fno-exceptions -fno-rtti -Wall -Wextra -Werror \
  --no-entry -sSTANDALONE_WASM -sFILESYSTEM=0 \
  -sALLOW_MEMORY_GROWTH -sINITIAL_MEMORY=16777216 -sMAXIMUM_MEMORY=1073741824 -sSTACK_SIZE=262144
