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
    // No point between samples can be more than this many times the largest sample.
    for (const auto& phase : taps_) {
      float sum_of = 0;
      for (float v : phase) sum_of += std::fabs(v);
      reach_ = std::max(reach_, sum_of);
    }
    reset();
  }

  void reset() {
    std::fill(history_, history_ + 2 * Taps, 0.f);
    std::fill(largest_, largest_ + kGroups, 0.f);
    at_ = group_ = filled_ = 0;
  }

  float push(float x) {
    take(x);
    return find();
  }

  // As push, for a limiter, which only asks how far a signal goes over `level`: where the
  // samples in hand are too small for it to get there, nothing is worked out and 0 is returned.
  float over(float x, float level) {
    take(x);
    float most = 0;
    for (float v : largest_) most = std::max(most, v);
    return most * reach_ > level ? find() : 0.f;
  }

 private:
  void take(float x) {
    history_[at_] = history_[at_ + Taps] = x;              // doubled, so reads never wrap
    at_ = (at_ + 1) % Taps;
    // The largest of each run of samples, over enough runs to cover all those in hand.
    if (filled_ == 0) largest_[group_] = 0;
    largest_[group_] = std::max(largest_[group_], std::fabs(x));
    if (++filled_ == kRun) {
      filled_ = 0;
      group_ = (group_ + 1) % kGroups;
    }
  }

  float find() const {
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

  static constexpr int kPoints = 8;
  static constexpr int kRun = 16;
  static constexpr int kGroups = Taps / kRun + 1;
  static_assert(Taps % 8 == 0, "taps come in eights");
  float taps_[kPoints - 1][Taps], history_[2 * Taps];
  float largest_[kGroups], reach_ = 1;
  int at_ = 0, group_ = 0, filled_ = 0;
};
