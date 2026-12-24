#pragma once
#include <algorithm>
#include <cmath>
#include "../../core/split.h"

// Owambe: spreads a sound by pitch. It is split into five bands and what lies under them; the
// engine places each band as a pair of points, wider the further apart its knob says.
namespace owambe {

enum Param { kSub, kLow, kMid, kHigh, kAir, kLift, kCentre, kBlur, kParams };
constexpr int kBands = 5;
constexpr int kParts = kBands + 1;    // the part that stays in the centre, then the bands
constexpr int kPoints = 1 + 2 * kBands;   // where they are heard from: the centre, two for each band

inline float kept(int k, float v) {
  const float low = k == kCentre ? 40.f : 0.f;
  const float high = k == kCentre ? 300.f : k == kLift ? 60.f : k == kBlur ? 1.f : 180.f;
  return std::min(high, std::max(low, v));
}

// Where the splits fall for a given "Centre below": each band keeps some room however high that is.
inline void edges(float centre, float out[kBands]) {
  out[0] = centre;
  out[1] = std::max(150.f, 2 * centre);    // Sub ends
  out[2] = std::max(600.f, 2 * out[1]);    // Low ends
  out[3] = 2500;                           // Mid ends
  out[4] = 8000;                           // High ends
}

// Fourth-order Linkwitz-Riley splits in a row. Every part is also put through the all-passes of
// the splits above its own, so that the six add back to an all-pass: flat in level.
class Splitter {
 public:
  void clear() {
    const float centre = centre_;
    *this = Splitter();
    centre_ = centre;
    tune();
  }

  void tune(float centre) {
    if (centre == centre_) return;
    centre_ = centre;
    tune();
  }

  void tick(float x, float out[kParts]) {
    float rest = x;
    for (int k = 0; k < kBands; ++k) {
      const Split& f = split_[k];
      const Section::Out first = s_[k][0].tick(f.a1, f.a2, f.a3, rest);
      out[k] = s_[k][1].tick(f.a1, f.a2, f.a3, first.low).low;
      rest = s_[k][2].tick(f.a1, f.a2, f.a3, first.high).high;
    }
    out[kBands] = rest;
    int at = 0;
    for (int part = 0; part < kBands - 1; ++part)
      for (int k = part + 1; k < kBands; ++k) out[part] = split_[k].turn(turn_[at++], out[part]);
  }

 private:
  void tune() {
    float hz[kBands];
    edges(centre_, hz);
    for (int k = 0; k < kBands; ++k) split_[k].set(hz[k]);
  }

  Split split_[kBands];
  Section s_[kBands][3];
  Section turn_[kBands * (kBands - 1) / 2];
  float centre_ = 0;
};

// Makes the two sides of one band unlike. Each side is the band with an all-passed copy of itself
// added or taken away: x + k Dx and x - k Dx. Added together they give the band back untouched
// but for level, so a fold to mono has no comb; k apart, their correlation is (1 - k2) / (1 + k2).
class Blur {
 public:
  void clear() { *this = Blur(); }

  // `low` and `high` are the band's edges.
  void tune(float low, float high) {
    for (int k = 0; k < kStages; ++k)
      tune_[k].set(std::min(20000.f, low * std::pow(high / low, (float(k) + 0.5f) / kStages)));
  }

  // The all-passed copy of channel `c`.
  float tick(int c, float x) {
    for (int k = 0; k < kStages; ++k) x = tune_[k].turn(s_[c][k], x);
    return x;
  }

 private:
  static constexpr int kStages = 2;
  Split tune_[kStages];
  Section s_[2][kStages];
};

// How much of the direct sound goes when the two ears are added, against the same sound left in
// one place. Both energies are smoothed over about half a second.
struct Fold {
  float whole = 0, spread = 0;

  void take(float wholeBlock, float spreadBlock) {
    const float a = whole == 0 ? 1.f : 0.0053f;
    whole += a * (wholeBlock - whole);
    spread += a * (spreadBlock - spread);
  }
  bool measured() const { return whole > 1e-8f; }
  // In dB; below nothing, the spread sound keeps more than the whole one did.
  float loss() const { return measured() ? 10 * std::log10(whole / (spread + 1e-12f)) : 0.f; }
};

}  // namespace owambe
