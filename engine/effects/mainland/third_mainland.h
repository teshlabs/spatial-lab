#pragma once
#include <algorithm>
#include <cmath>
#include "../../core/math.h"

// Third Mainland: one compressor over a group. A detector hears the group's sounds together before
// they are placed, and one gain turns each of them down where it stands, so the group keeps its
// balance and its places. Turned towards "each its own", every sound follows a detector of its own.
namespace mainland {

// Places of the numbers in the effect's slot. The group is its number among those in the engine.
enum Param { kThreshold, kRatio, kAttack, kRelease, kMakeUp, kSkip, kMix, kOwn, kGroup, kParams };

constexpr float kRatios[] = {1.5f, 2, 4, 10};
constexpr float kAttacksMs[] = {0.1f, 0.3f, 1, 3, 10, 30};
constexpr float kReleasesMs[] = {100, 300, 600, 1200, 0};   // 0 is Auto
constexpr float kKneeDb = 6;
constexpr float kDamping = 1.41421356f;   // Butterworth

struct Settings {
  float thresholdDb = -18, ratio = 4, attack = 0, release = 0, sustainAttack = 0, sustainRelease = 0;
  bool automatic = false;
  float knee = 0;   // the peak at which the knee starts
  float makeUp = 1, skipHz = 0, mix = 1, own = 0;
  // The second-order high-pass the detector hears through (state-variable form).
  float a1 = 0, a2 = 0, a3 = 0;

  // The one-pole coefficient that covers 63% of a step in `ms`.
  static float pole(float ms) { return std::exp(-1.f / (0.001f * ms * 48000.f)); }

  void set(const float* p) {
    const auto at = [&](int k, int count) { return std::max(0, std::min(count - 1, int(p[k] + 0.5f))); };
    const auto limit = [](float v, float low, float high) { return std::min(high, std::max(low, v)); };
    thresholdDb = limit(p[kThreshold], -40, 0);
    knee = dbToGain(thresholdDb - kKneeDb / 2);
    ratio = kRatios[at(kRatio, 4)];
    attack = pole(kAttacksMs[at(kAttack, 6)]);
    const float releaseMs = kReleasesMs[at(kRelease, 5)];
    automatic = releaseMs == 0;
    release = pole(automatic ? 100.f : releaseMs);
    sustainAttack = pole(500);
    sustainRelease = pole(1200);
    makeUp = dbToGain(limit(p[kMakeUp], 0, 20));
    skipHz = limit(p[kSkip], 20, 500);
    const float g = std::tan(kPi * skipHz / 48000.f);
    a1 = 1 / (1 + g * (g + kDamping));
    a2 = g * a1;
    a3 = g * a2;
    mix = limit(p[kMix], 0, 1);
    own = limit(p[kOwn], 0, 1);
  }

  // How far a level is turned down, in dB: Giannoulis, Massberg and Reiss, "Digital dynamic range
  // compressor design", JAES 60(6), 2012, equation 4.
  float curve(float levelDb) const {
    const float over = levelDb - thresholdDb, slope = 1 - 1 / ratio;
    if (2 * over <= -kKneeDb) return 0;
    if (2 * over >= kKneeDb) return slope * over;
    const float into = over + kKneeDb / 2;
    return slope * into * into / (2 * kKneeDb);
  }
};

class Detector {
 public:
  void clear() { *this = Detector(); }

  // Hears `n` samples of both channels and writes how far to turn down at each, in dB.
  void process(const float* left, const float* right, const Settings& s, float* reductionDb, int n) {
    for (int i = 0; i < n; ++i) {
      float x = left[i], y = right[i];
      if (s.skipHz > 20) x = highPass(s, 0, x), y = highPass(s, 1, y);
      // Most samples are under the knee, and need no logarithm to say so.
      const float peak = std::max(std::fabs(x), std::fabs(y));
      const float want = peak > s.knee ? s.curve(20.f * std::log10(peak)) : 0;
      fast_ = follow(fast_, want, s.attack, s.release);
      reductionDb[i] = fast_;
      if (s.automatic) {
        // A second follower that only what lasts can charge, and that lets go slowly.
        slow_ = follow(slow_, want, s.sustainAttack, s.sustainRelease);
        reductionDb[i] = std::max(fast_, slow_);
      }
    }
  }

 private:
  static float follow(float now, float want, float attack, float release) {
    const float a = want > now ? attack : release;
    const float next = want + a * (now - want);
    return next > 1e-6f ? next : 0;
  }
  float highPass(const Settings& s, int c, float x) {
    const float v3 = x + 1e-18f - low_[c], v1 = s.a1 * band_[c] + s.a2 * v3, v2 = low_[c] + s.a2 * band_[c] + s.a3 * v3;
    band_[c] = 2 * v1 - band_[c];
    low_[c] = 2 * v2 - low_[c];
    return x - kDamping * v1 - v2;
  }

  float fast_ = 0, slow_ = 0;
  float band_[2] = {}, low_[2] = {};
};

}  // namespace mainland
