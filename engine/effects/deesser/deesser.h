#pragma once
#include <algorithm>
#include <cmath>
#include "../../core/math.h"
#include "../../core/split.h"

// A de-esser: when the sibilants are loud, everything above the chosen frequency is turned down
// by a high shelf that moves with them. With nothing to do the shelf is flat and the sound goes
// through unchanged, sample for sample. Listen plays what the detector hears. It adds no delay.
class DeEsser {
 public:
  enum { kFrequency, kThreshold, kAmount, kListen, kParams };

  void set(const float* p) {
    const float hz = std::clamp(p[kFrequency], 2000.f, 12000.f);
    threshold_ = std::clamp(p[kThreshold], -60.f, 0.f);
    most_ = std::clamp(p[kAmount], 0.f, 24.f);
    listen_ = p[kListen] >= 0.5f;
    const float g = std::tan(3.14159265f * hz / 48000), k = Section::kDamping;
    g_ = g;
    a1_ = 1 / (1 + g * (g + k));
    a2_ = g * a1_;
    a3_ = g * a2_;
  }

  void clear() {
    for (auto& s : detector_) s = {};
    for (auto& s : shelf_) s = {};
    level_ = 0;
    turned_ = 0;
  }

  void process(float* const* x, int channels, int n) {
    for (int k = 0; k < n; ++k) {
      float heard[2], peak = 0;
      for (int c = 0; c < channels; ++c) {
        // Twelve dB an octave into the detector, so that loud vowels do not set it off.
        heard[c] = detector_[2 * c + 1].tick(a1_, a2_, a3_, detector_[2 * c].tick(a1_, a2_, a3_, x[c][k]).high).high;
        peak = std::max(peak, std::fabs(heard[c]));
      }
      level_ = peak > level_ ? peak : level_ * kFall;
      const float want = std::clamp(gainToDb(level_) - threshold_, 0.f, most_);
      turned_ = want + (turned_ - want) * (want > turned_ ? kAttack : kRelease);
      // The shelf of Zavalishin's state-variable filter, which stays steady while its gain moves.
      const float A = turned_ > 1e-3f ? dbToGain(-turned_ / 2) : 1.f;
      const float g = g_ * std::sqrt(A), damping = Section::kDamping;
      const float a1 = 1 / (1 + g * (g + damping)), a2 = g * a1, a3 = g * a2;
      for (int c = 0; c < channels; ++c) {
        const float in = x[c][k];
        const Section::Out out = shelf_[c].tick(a1, a2, a3, in);
        if (listen_) x[c][k] = heard[c];
        else if (A != 1) x[c][k] = A * A * in + damping * (1 - A) * A * out.band + (1 - A * A) * out.low;
      }
    }
  }

 private:
  static constexpr float kFall = 0.99584f;      // 5 ms
  static constexpr float kAttack = 0.97938f;    // 1 ms
  static constexpr float kRelease = 0.99931f;   // 30 ms

  float threshold_ = -30, most_ = 8, g_ = 0, a1_ = 1, a2_ = 0, a3_ = 0;
  bool listen_ = false;
  Section detector_[4];
  Section shelf_[2];
  float level_ = 0, turned_ = 0;
};
