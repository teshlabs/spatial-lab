#pragma once
#include "../../core/math.h"


// tanh saturation with first-order antiderivative anti-aliasing.
struct Saturator {
  double x1 = 0, F1 = 0;   // the last input and F of it, which is half the work of each sample
  static double F(double x) { x = std::fabs(x); return x + std::log1p(std::exp(-2 * x)) - std::log(2.0); }
  float tick(float in, float drive) {
    const double x = in * drive, d = x - x1;
    const double now = F(x);
    const double y = std::fabs(d) > 1e-5 ? (now - F1) / d : std::tanh(0.5 * (x + x1));
    x1 = x;
    F1 = now;
    return float(y);
  }
};
