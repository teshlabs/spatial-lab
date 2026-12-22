#!/bin/sh
# Builds the engine to WebAssembly. Needs emcc (Emscripten 7.0.5) on the PATH.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
out="$root/app/public"
mkdir -p "$out"
emcc "$root/engine/wasm/api.cpp" -o "$out/engine.wasm" \
  -std=c++17 -O3 -msimd128 -fno-exceptions -fno-rtti -Wall -Wextra -Werror \
  --no-entry -sSTANDALONE_WASM -sFILESYSTEM=0 \
  -sINITIAL_MEMORY=33554432 -sSTACK_SIZE=65536 \
  -sEXPORTED_FUNCTIONS=_sl_front_gain
