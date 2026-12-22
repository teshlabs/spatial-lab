#pragma once
#include "math.h"


// parametric EQ band (state-variable form: stays stable while you sweep it).
struct Bell {
  float a1, a2, a3, m1, s1 = 0, s2 = 0;
  void set(float fs, float hz, float q, float db) {
    const float A = std::pow(10.f, db / 40.f), g = std::tan(kPi * hz / fs), k = 1 / (q * A);
    a1 = 1 / (1 + g * (g + k));  a2 = g * a1;  a3 = g * a2;  m1 = k * (A * A - 1);
  }
  float tick(float x) {
    const float v3 = x - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * v1 - s1;  s2 = 2 * v2 - s2;
    return x + m1 * v1;
  }
};
