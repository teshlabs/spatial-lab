#pragma once
#include <algorithm>
#include <cmath>
#include "math.h"

// Largest magnitude a signal reaches between two samples, found at eight points per sample with
// a windowed sinc. The answer is for the stretch from the sample Taps/2 ago to the one after it.
// Flat noise is the hardest case: against 16 points and 128 taps, 64 taps here read it up to
// 0.8 dB low and 128 taps up to 0.2 dB.
template <int Taps>
class FinePeak {
 public:
  static constexpr int kDelay = Taps / 2;

  FinePeak() {
    for (int p = 1; p < kPoints; ++p) {
      double sum = 0;
      for (int i = 0; i < Taps; ++i) {
        const double t = i - (Taps / 2 - 1) - p / double(kPoints);
        const double w = 0.5 + 0.5 * std::cos(3.141592653589793 * t / (Taps / 2));
        const double v = std::sin(3.141592653589793 * t) / (3.141592653589793 * t) * w;
        taps_[p - 1][i] = float(v);
        sum += v;
      }
      for (float& v : taps_[p - 1]) v = float(v / sum);
    }
    reset();
  }

  void reset() {
    std::fill(history_, history_ + 2 * Taps, 0.f);
    at_ = 0;
  }

  float push(float x) {
    history_[at_] = history_[at_ + Taps] = x;              // doubled, so reads never wrap
    at_ = (at_ + 1) % Taps;
    const float* old = history_ + at_;
    float peak = std::fabs(old[Taps / 2 - 1]);
    for (const auto& phase : taps_) {
      float v[8] = {};                                      // eight sums side by side vectorise
      for (int i = 0; i < Taps; i += 8)
        for (int k = 0; k < 8; ++k) v[k] += phase[i + k] * old[i + k];
      const float sum = ((v[0] + v[4]) + (v[1] + v[5])) + ((v[2] + v[6]) + (v[3] + v[7]));
      peak = std::max(peak, std::fabs(sum));
    }
    return peak;
  }

 private:
  static constexpr int kPoints = 8;
  static_assert(Taps % 8 == 0, "taps come in eights");
  float taps_[kPoints - 1][Taps], history_[2 * Taps];
  int at_ = 0;
};
