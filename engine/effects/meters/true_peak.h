#pragma once
#include <algorithm>
#include <cmath>

// Largest level between samples as well as on them, estimated at four times the sample rate with
// a windowed sinc (the method of ITU-R BS.1770 annex 2). Does not allocate.
class TruePeak {
 public:
  TruePeak() {
    for (int p = 1; p < 4; ++p) {
      double sum = 0;
      for (int i = 0; i < kTaps; ++i) {
        const double t = i - (kTaps / 2 - 1) - p / 4.0, pi = 3.141592653589793;
        const double v = std::sin(pi * t) / (pi * t) * (0.5 + 0.5 * std::cos(pi * t / (kTaps / 2)));
        taps_[p - 1][i] = float(v);
        sum += v;
      }
      for (float& v : taps_[p - 1]) v = float(v / sum);
    }
  }

  void push(const float* x, int n) {
    for (int i = 0; i < n; ++i) {
      history_[at_] = history_[at_ + kTaps] = x[i];
      at_ = (at_ + 1) % kTaps;
      const float* old = history_ + at_;
      peak_ = std::max(peak_, std::fabs(old[kTaps / 2 - 1]));
      for (const auto& phase : taps_) {
        float v = 0;
        for (int k = 0; k < kTaps; ++k) v += phase[k] * old[k];
        peak_ = std::max(peak_, std::fabs(v));
      }
    }
  }

  // The highest so far, and start again.
  float take() {
    const float p = peak_;
    peak_ = 0;
    return p;
  }

 private:
  static constexpr int kTaps = 48;
  float taps_[3][kTaps], history_[2 * kTaps] = {}, peak_ = 0;
  int at_ = 0;
};
