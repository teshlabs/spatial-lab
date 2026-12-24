#pragma once
#include <cmath>
#include "math.h"

// One second-order state-variable section (Butterworth), giving low-pass, band and high-pass.
// Two in a row make one side of a fourth-order Linkwitz-Riley split.
struct Section {
  float ic1 = 0, ic2 = 0;
  struct Out { float low, band, high; };
  Out tick(float a1, float a2, float a3, float x) {
    const float v3 = x - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2 * v1 - ic1;
    ic2 = 2 * v2 - ic2;
    return {v2, v1, x - kDamping * v1 - v2};
  }
  static constexpr float kDamping = 1.41421356f;
};

struct Split {
  float a1 = 1, a2 = 0, a3 = 0;
  void set(float hz) {
    const float g = std::tan(kPi * hz / 48000.f);
    a1 = 1 / (1 + g * (g + Section::kDamping));
    a2 = g * a1;
    a3 = g * a2;
  }
  // The all-pass that the two sides of this split add up to.
  float turn(Section& s, float x) const { return x - 2 * Section::kDamping * s.tick(a1, a2, a3, x).band; }
};
