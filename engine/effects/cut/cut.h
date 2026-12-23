#pragma once
#include "../../core/math.h"

// One side of a Butterworth low or high cut: up to four second-order state-variable sections
// whose Q values put the poles on a circle, for 12, 24, 36 or 48 dB per octave.
struct Cut {
  static constexpr int kSections = 4;
  struct Section { float a1 = 0, a2 = 0, a3 = 0, k = 1, s1 = 0, s2 = 0; } part[kSections];
  int sections = 0;
  bool high = false;   // true removes lows (a high-pass)

  void set(float fs, float hz, int slopeDb, bool removeLows) {
    high = removeLows;
    sections = std::min(kSections, std::max(1, slopeDb / 12));
    const float g = std::tan(kPi * std::min(hz, 0.45f * fs) / fs);
    for (int i = 0; i < sections; ++i) {
      Section& s = part[i];
      s.k = 2 * std::cos(kPi * float(2 * i + 1) / float(4 * sections));
      s.a1 = 1 / (1 + g * (g + s.k));  s.a2 = g * s.a1;  s.a3 = g * s.a2;
    }
  }
  float tick(float x) {
    for (int i = 0; i < sections; ++i) {
      Section& s = part[i];
      const float v3 = x - s.s2, v1 = s.a1 * s.s1 + s.a2 * v3, v2 = s.s2 + s.a2 * s.s1 + s.a3 * v3;
      s.s1 = 2 * v1 - s.s1;  s.s2 = 2 * v2 - s.s2;
      x = high ? x - s.k * v1 - v2 : v2;
    }
    return x;
  }
  void clear() { for (auto& s : part) s.s1 = s.s2 = 0; }
};
