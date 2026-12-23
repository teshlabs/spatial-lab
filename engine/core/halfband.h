#pragma once
#include <cmath>

// Doubles or halves the sample rate with a half-band filter made of two chains of first-order
// all-passes, one per phase (Valenzuela and Constantinides, IEE Proc. 130, 1983). It costs one
// multiply per section and delays low frequencies by only a few samples, at the price of a
// phase that is not linear near the top of the band.
//
// The coefficients are those of an elliptic filter, from the closed formulas of its modular
// functions (Gazsi, IEEE Trans. CAS-32, 1985).
template <int Sections>
struct HalfbandDesign {
  float c[Sections];

  // `transition` is the width of the slope around a quarter of the higher rate, as a fraction
  // of that rate.
  explicit HalfbandDesign(double transition) {
    const double pi = 3.141592653589793;
    double k = std::tan((1 - 2 * transition) * pi / 4);
    k *= k;
    const double root = std::pow(1 - k * k, 0.25);
    const double e = 0.5 * (1 - root) / (1 + root), e4 = e * e * e * e;
    const double q = e * (1 + e4 * (2 + e4 * (15 + 150 * e4)));   // the elliptic nome
    const int order = 2 * Sections + 1;
    for (int n = 1; n <= Sections; ++n) {
      double top = 0, bottom = 0.5, term = 1;
      for (int i = 0, sign = 1; std::fabs(term) > 1e-20; ++i, sign = -sign) {
        term = std::pow(q, i * (i + 1)) * std::sin((2 * i + 1) * n * pi / order);
        top += sign * term;
      }
      term = 1;
      for (int i = 1, sign = -1; std::fabs(term) > 1e-20; ++i, sign = -sign) {
        term = std::pow(q, i * i) * std::cos(2 * i * n * pi / order);
        bottom += sign * term;
      }
      const double w = top * std::pow(q, 0.25) / bottom, w2 = w * w;
      const double x = std::sqrt((1 - w2 * k) * (1 - w2 / k)) / (1 + w2);
      c[n - 1] = float((1 - x) / (1 + x));
    }
  }
};

// The state of one filter, going up or going down.
template <int Sections>
class Halfband {
 public:
  using Design = HalfbandDesign<Sections>;

  void clear() {
    for (int i = 0; i < Sections; ++i) x_[i] = y_[i] = 0;
  }

  // One sample in, two out at twice the rate.
  void up(const Design& d, float in, float out[2]) {
    float a = in, b = in;
    for (int i = 0; i < Sections; i += 2) a = pass(d, i, a);
    for (int i = 1; i < Sections; i += 2) b = pass(d, i, b);
    out[0] = a;
    out[1] = b;
  }

  // Two samples in, one out at half the rate.
  float down(const Design& d, float first, float second) {
    float a = second, b = first;
    for (int i = 0; i < Sections; i += 2) a = pass(d, i, a);
    for (int i = 1; i < Sections; i += 2) b = pass(d, i, b);
    return 0.5f * (a + b);
  }

 private:
  float pass(const Design& d, int i, float in) {
    const float out = d.c[i] * (in - y_[i]) + x_[i];
    x_[i] = in;
    y_[i] = out;
    return out;
  }
  float x_[Sections] = {}, y_[Sections] = {};
};
