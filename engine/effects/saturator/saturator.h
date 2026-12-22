#pragma once
#include "../../core/math.h"


// tanh saturation with first-order antiderivative anti-aliasing.
struct Saturator {
  double x1 = 0;
  static double F(double x) { x = std::fabs(x); return x + std::log1p(std::exp(-2 * x)) - std::log(2.0); }
  float tick(float in, float drive) {
    const double x = in * drive, d = x - x1;
    const double y = std::fabs(d) > 1e-5 ? (F(x) - F(x1)) / d : std::tanh(0.5 * (x + x1));
    x1 = x;
    return float(y);
  }
};
