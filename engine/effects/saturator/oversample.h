#pragma once
#include <array>
#include "../../core/math.h"

// Runs a curve at 2 or 4 times the sample rate between two linear-phase filters, so that the
// harmonics it makes above 24 kHz are removed instead of folding back. Both factors delay the
// signal by exactly kLatency samples, so export (4x) lines up with playback (2x).
class Oversampled {
 public:
  static constexpr int kLatency = 31;
  static constexpr int kMaxFactor = 4;

  // Windowed sinc with its cutoff at 22.5 kHz, built once and shared.
  struct Filters {
    float two[2 * kLatency + 1], four[4 * kLatency + 1];
    Filters() {
      design(two, 2);
      design(four, 4);
    }
    static void design(float* h, int factor) {
      const int n = factor * kLatency + 1;
      const double cutoff = 22500.0 / (48000.0 * factor), pi = 3.141592653589793;
      auto bessel = [](double x) {
        double sum = 1, term = 1;
        for (int k = 1; k < 30; ++k) { term *= (x / (2 * k)) * (x / (2 * k)); sum += term; }
        return sum;
      };
      double total = 0;
      for (int i = 0; i < n; ++i) {
        const double t = i - (n - 1) / 2.0, r = 2.0 * i / (n - 1) - 1;
        const double sinc = t == 0 ? 2 * cutoff : std::sin(2 * pi * cutoff * t) / (pi * t);
        h[i] = float(sinc * bessel(7 * std::sqrt(1 - r * r)) / bessel(7));
        total += h[i];
      }
      for (int i = 0; i < n; ++i) h[i] = float(h[i] / total);
    }
  };

  void clear() {
    in_.fill(0);
    out_.fill(0);
    inAt_ = outAt_ = 0;
  }

  // factor is 2 or 4.
  template <class Curve>
  float tick(const Filters& f, int factor, float x, Curve curve) {
    const float* h = factor == 4 ? f.four : f.two;
    const int taps = factor * kLatency + 1;
    inAt_ = (inAt_ + 1) % kIn;
    in_[inAt_] = x;
    float y = 0;
    for (int p = 0; p < factor; ++p) {
      float v = 0;
      for (int k = 0, i = p; i < taps; ++k, i += factor) v += h[i] * in_[(inAt_ + kIn - k) % kIn];
      outAt_ = (outAt_ + 1) % kOut;
      out_[outAt_] = curve(v * float(factor));
      if (p == 0)
        for (int i = 0; i < taps; ++i) y += h[i] * out_[(outAt_ + kOut - i) % kOut];
    }
    return y;
  }

 private:
  static constexpr int kIn = kLatency + 1;
  static constexpr int kOut = kMaxFactor * kLatency + 1;
  std::array<float, kIn> in_{};
  std::array<float, kOut> out_{};
  int inAt_ = 0, outAt_ = 0;
};
