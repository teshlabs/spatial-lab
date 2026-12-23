#pragma once
#include "../../core/delay.h"
#include "../../core/math.h"

// Echoes of one sound, each a tap of the same line: quieter and duller than the one before. The
// engine places every echo a further turn around the head.
struct SpatialDelay {
  static constexpr int kEchoes = 5;
  static constexpr int kSize = 1 << 17;       // 2.7 s at 48 kHz
  static constexpr int kMaxGap = kSize / kEchoes - 1;

  DelayLine<kSize> line;
  float tone[kEchoes] = {};                   // one low-pass state per echo
  int gap = 0;                                // samples between echoes in the last block

  void clear() {
    line.clear();
    for (float& t : tone) t = 0;
    gap = 0;
  }

  // Takes a block of the sound and fills out[k] with echo k + 1. `cutoff` is where the first
  // echo's highs start to fall; each later one is filtered again. A change of time fades from
  // the old taps to the new ones, so there is no pitch bend.
  void process(const float* in, int n, int newGap, float cutoff, float out[][128]) {
    newGap = std::min(kMaxGap, std::max(1, newGap));
    const int old = gap ? gap : newGap;
    const float a = 1.f - std::exp(-2.f * kPi * cutoff / 48000.f);
    for (int i = 0; i < n; ++i) {
      line.push(in[i] + 1e-18f);
      const float t = float(i + 1) / float(n);
      for (int k = 0; k < kEchoes; ++k) {
        const float from = line.read((k + 1) * old);
        const float tap = from + t * (line.read((k + 1) * newGap) - from);
        // Later echoes use a lower cutoff, as if filtered once more each time round.
        out[k][i] = tone[k] += a / float(k + 1) * (tap - tone[k]);
      }
    }
    gap = newGap;
  }
};
