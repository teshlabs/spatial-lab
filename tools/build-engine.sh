#!/bin/sh
# Builds the engine to WebAssembly and copies the filters and their licences into the app.
# Needs emcc (Emscripten 7.0.5) on the PATH.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
out="$root/app/public"
mkdir -p "$out/filters"
cp "$root"/third_party/obr/*.wav "$root"/third_party/obr/NOTES.md "$out/filters/"
# The patent licence must travel with every copy of the renderer's work.
cp "$root/third_party/obr/LICENSE" "$out/filters/LICENSE.txt"
cp "$root/third_party/obr/PATENTS" "$out/filters/PATENTS.txt"
em++ "$root/engine/wasm/api.cpp" "$root/engine/engine.cpp" -o "$out/engine.wasm" \
  -std=c++17 -O3 -msimd128 -fno-exceptions -fno-rtti -Wall -Wextra -Werror \
  --no-entry -sSTANDALONE_WASM -sFILESYSTEM=0 \
  -sINITIAL_MEMORY=33554432 -sSTACK_SIZE=262144
