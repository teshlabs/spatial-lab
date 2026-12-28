#pragma once
#include <cstdint>

// Triangular dither of one step of 24 bits either way, from the sample's place in the file.
// app/src/export/dither.ts makes the same numbers.
inline double dither(uint32_t frame, uint32_t channel) {
  auto mix = [](uint32_t x) {
    x = (x ^ (x >> 16)) * 0x7feb352du;
    x = (x ^ (x >> 15)) * 0x846ca68bu;
    return x ^ (x >> 16);
  };
  const uint32_t key = frame * 64u + channel;
  return (double(mix(key * 2u)) - double(mix(key * 2u + 1u))) / 4294967296.0;
}
