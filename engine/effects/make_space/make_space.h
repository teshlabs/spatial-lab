#pragma once
#include <algorithm>
#include "../../core/math.h"

// Lets speech sit over music without the music dropping all the time: while the voice speaks,
// the other sounds are turned down, dipped where speech is understood, moved aside, or both of
// the last two.
enum class Space { Off, Down, Dip, Aside, DipAndAside };

struct MakeSpace {
  Space mode = Space::Off;
  int voice = -1;           // which sound is the voice
  float downDb = 8;         // how far the music drops
  float dipDb = 6;          // depth of the dip
  float radians = 0.6f;     // how far sounds move aside

  static constexpr float kDipHz = 2000;   // middle of the range that carries consonants
  static constexpr float kDipQ = 0.7f;

  bool down() const { return mode == Space::Down; }
  bool dips() const { return mode == Space::Dip || mode == Space::DipAndAside; }
  bool moves() const { return mode == Space::Aside || mode == Space::DipAndAside; }
};

// Follows whether someone is speaking: 0 is silence, 1 is speech. It opens quickly, waits out
// the gaps between words and closes gently.
class SpeechDetector {
 public:
  void clear() { amount_ = 0; held_ = 0; }
  float amount() const { return amount_; }

  // One block of the voice at the level it is heard.
  void push(const float* x, int n, float gain) {
    float energy = 0;
    for (int i = 0; i < n; ++i) energy += x[i] * x[i];
    const float rms = std::sqrt(energy / float(n)) * gain;
    if (rms > kThreshold) held_ = int(kHoldSeconds * 48000);
    else held_ = std::max(0, held_ - n);
    const float target = held_ > 0 ? 1.f : 0.f;
    const float seconds = target > amount_ ? kAttackSeconds : kReleaseSeconds;
    amount_ += (1 - std::exp(-float(n) / (seconds * 48000))) * (target - amount_);
    if (amount_ < 1e-4f) amount_ = 0;
  }

 private:
  static constexpr float kThreshold = 0.0056f;   // -45 dBFS
  static constexpr float kHoldSeconds = 0.3f;
  static constexpr float kAttackSeconds = 0.03f;
  static constexpr float kReleaseSeconds = 0.25f;
  float amount_ = 0;
  int held_ = 0;
};
