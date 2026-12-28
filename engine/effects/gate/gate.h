#pragma once
#include <algorithm>
#include <cmath>
#include "../../core/math.h"
#include "../../core/split.h"

// A gate and downward expander. Below the threshold the sound is turned down by the ratio less
// one for every dB under, no further than the range. The detector can listen to part of the band
// only, so that a kick does not open the gate on a voice. It adds no delay.
class Gate {
 public:
  enum { kThreshold, kRatio, kRange, kAttack, kHold, kRelease, kLow, kHigh, kParams };

  void set(const float* p) {
    threshold_ = std::clamp(p[kThreshold], -80.f, 0.f);
    ratio_ = std::clamp(p[kRatio], 1.f, 20.f);
    range_ = std::clamp(p[kRange], 0.f, 80.f);
    attack_ = coefficient(std::clamp(p[kAttack], 0.05f, 100.f));
    release_ = coefficient(std::clamp(p[kRelease], 5.f, 2000.f));
    hold_ = int(std::clamp(p[kHold], 0.f, 1000.f) * 48);
    lowOn_ = p[kLow] > 20;
    highOn_ = p[kHigh] < 20000;
    design(low_, std::clamp(p[kLow], 20.f, 4000.f));
    design(high_, std::clamp(p[kHigh], 200.f, 20000.f));
  }

  void clear() {
    for (auto& s : sections_) s = {};
    level_ = 0;
    held_ = 0;
    turned_ = 0;
    fresh_ = true;
  }

  void process(float* const* x, int channels, int n) {
    for (int k = 0; k < n; ++k) {
      float peak = 0;
      for (int c = 0; c < channels; ++c) {
        float v = x[c][k];
        if (lowOn_) v = sections_[2 * c].tick(low_.a1, low_.a2, low_.a3, v).high;
        if (highOn_) v = sections_[2 * c + 1].tick(high_.a1, high_.a2, high_.a3, v).low;
        peak = std::max(peak, std::fabs(v));
      }
      // The detector follows peaks up at once and falls away over 10 ms, so a low note does
      // not chatter the gate.
      level_ = peak > level_ ? peak : level_ * kFall;
      const float under = threshold_ - gainToDb(level_);
      float want = under > 0 ? std::min(range_, under * (ratio_ - 1)) : 0;
      if (fresh_) turned_ = want, fresh_ = false;
      if (want <= turned_) {
        // Opening: the attack, and the hold starts over.
        turned_ = want + (turned_ - want) * attack_;
        held_ = hold_;
      } else if (held_ > 0) {
        --held_;
      } else {
        turned_ = want + (turned_ - want) * release_;
      }
      const float gain = dbToGain(-turned_);
      for (int c = 0; c < channels; ++c) x[c][k] *= gain;
    }
  }

 private:
  struct Cut { float a1 = 1, a2 = 0, a3 = 0; };
  static void design(Cut& c, float hz) {
    const float g = std::tan(3.14159265f * hz / 48000), k = Section::kDamping;
    c.a1 = 1 / (1 + g * (g + k));
    c.a2 = g * c.a1;
    c.a3 = g * c.a2;
  }
  static float coefficient(float ms) { return std::exp(-1.f / (0.001f * ms * 48000)); }
  static constexpr float kFall = 0.99792f;   // 10 ms

  float threshold_ = -40, ratio_ = 4, range_ = 40, attack_ = 0, release_ = 0;
  int hold_ = 0, held_ = 0;
  bool lowOn_ = false, highOn_ = false, fresh_ = true;
  Cut low_, high_;
  Section sections_[4];
  float level_ = 0, turned_ = 0;
};
