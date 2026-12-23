#pragma once
#include "../../core/bell.h"

// Shelving filter in the same state-variable form as Bell (A. Simper, "Linear trapezoidal
// state variable filter", Cytomic, 2013).
struct Shelf {
  float a1 = 0, a2 = 0, a3 = 0, m0 = 1, m1 = 0, m2 = 0, s1 = 0, s2 = 0;
  void set(float fs, float hz, float db, bool high) {
    const float A = std::pow(10.f, db / 40.f), k = std::sqrt(2.f);
    const float g = std::tan(kPi * hz / fs) * (high ? std::sqrt(A) : 1.f / std::sqrt(A));
    a1 = 1 / (1 + g * (g + k));  a2 = g * a1;  a3 = g * a2;
    if (high) { m0 = A * A;  m1 = k * (1 - A) * A;  m2 = 1 - A * A; }
    else { m0 = 1;  m1 = k * (A - 1);  m2 = A * A - 1; }
  }
  float tick(float x) {
    const float v3 = x - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * v1 - s1;  s2 = 2 * v2 - s2;
    return m0 * x + m1 * v1 + m2 * v2;
  }
};

// A low shelf, two bells and a high shelf in series, for one channel.
struct Eq {
  Shelf low, high;
  Bell mid{}, dip{};

  void set(float fs, float lowHz, float lowDb, float midHz, float midQ, float midDb,
           float dipHz, float dipQ, float dipDb, float highHz, float highDb) {
    low.set(fs, lowHz, lowDb, false);
    mid.set(fs, midHz, midQ, midDb);
    dip.set(fs, dipHz, dipQ, dipDb);
    high.set(fs, highHz, highDb, true);
  }
  float tick(float x) { return high.tick(dip.tick(mid.tick(low.tick(x)))); }
  void clear() { low.s1 = low.s2 = high.s1 = high.s2 = mid.s1 = mid.s2 = dip.s1 = dip.s2 = 0; }
};
