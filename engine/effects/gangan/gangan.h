#pragma once
#include <algorithm>
#include <cmath>
#include "../../core/delay.h"
#include "../../core/math.h"
#include "../saturator/oversample.h"

// Gangan: a transient shaper. It compares followers of the level that move at different speeds,
// in decibels, so that quiet hits and loud ones are treated alike, and turns the start of each hit
// and what rings after it up or down apart. A soft ceiling follows.
namespace gangan {

enum Param { kStrike, kRing, kSense, kSpeed, kClip, kBlend, kParams };

class Gangan {
 public:
  void clear() {
    *this = Gangan();
  }

  void set(const float* p) {
    const auto limit = [](float v, float low, float high) { return std::min(high, std::max(low, v)); };
    strikeTo_ = limit(p[kStrike], -15, 15);
    ringTo_ = limit(p[kRing], -15, 15);
    // How many dB apart the followers must be for the whole of a knob: 20 down to 4.
    range_ = 20 - 16 * limit(p[kSense], 0, 1);
    const float speed = limit(p[kSpeed], 1, 50);
    // The slow follower, two one-poles in a row, has all but reached the level after Speed; what
    // rings is heard against a follower twenty times as slow to fall.
    rise_ = 1 - std::exp(-6 / (0.001f * speed * 48000));
    fall_ = std::exp(-1 / (0.02f * speed * 48000));
    clipTo_ = limit(p[kClip], 0, 1);
    blendTo_ = limit(p[kBlend], 0, 1);
  }

  // The gain in dB at the last sample.
  float gain() const { return gain_; }

  // Runs over one or two channels in place, `n` samples at most a block, both turned alike. The
  // sound comes out Oversampled::latency(factor) samples late, also when off or at rest.
  void process(float* const* x, int channels, int n, int factor, const Oversampled::Filters& filters, bool on) {
    const bool engaged = on && blendTo_ > 0 && (strikeTo_ != 0 || ringTo_ != 0 || clipTo_ > 0 || strike_ != 0 || ring_ != 0 || clip_ > 0);
    const float wetTo = engaged ? 1.f : 0.f;
    if (fresh_) {
      strike_ = strikeTo_;
      ring_ = ringTo_;
      clip_ = clipTo_;
      blend_ = blendTo_;
      wet_ = wetTo;
      fresh_ = false;
    }
    const float strikeFrom = strike_, ringFrom = ring_, clipFrom = clip_, blendFrom = blend_, wetFrom = wet_;
    const float step = float(n) / 128.f;
    strike_ = glide(strike_, strikeTo_, step);
    ring_ = glide(ring_, ringTo_, step);
    clip_ = glide(clip_, clipTo_, step);
    blend_ = glide(blend_, blendTo_, step);
    wet_ = wetTo;
    const int late = Oversampled::latency(factor);
    const bool resting = wetFrom == 0 && wetTo == 0;
    float heardIn = 0, heardOut = 0;
    for (int i = 0; i < n; ++i) {
      const float t = float(i + 1) / float(n);
      float peak = std::fabs(x[0][i]);
      if (channels == 2) peak = std::max(peak, std::fabs(x[1][i]));
      heardIn = std::max(heardIn, peak);
      const float strike = strikeFrom + (strike_ - strikeFrom) * t, ring = ringFrom + (ring_ - ringFrom) * t;
      const float gain = follow(peak, strike, ring);
      const float wet = wetFrom + (wet_ - wetFrom) * t, blend = blendFrom + (blend_ - blendFrom) * t;
      const float clip = clipFrom + (clip_ - clipFrom) * t;
      const float ceiling = dbToGain(12 - 30 * clip);
      for (int c = 0; c < channels; ++c) {
        dry_[c].push(x[c][i]);
        const float dry = dry_[c].read(late);
        if (resting) {
          x[c][i] = dry;
        } else {
          // The gain is worked out from the sound as it arrives and applied to it there. The
          // ceiling is oversampled even when it is out of reach, so that bringing it in does not
          // change the path the sound takes.
          const float y = over_[c].tick(filters, factor, x[c][i] * gain, [&](float v) { return soft(v, ceiling); });
          x[c][i] = dry + wet * blend * (y - dry);
        }
        heardOut = std::max(heardOut, std::fabs(x[c][i]));
      }
    }
    if (wet_ == 0 || (heardIn == 0 && heardOut < 1e-7f))
      for (auto& o : over_) o.clear();
  }

 private:
  static float glide(float now, float to, float step) {
    const float next = now + 0.25f * step * (to - now);
    return std::fabs(to - next) < 1e-3f ? to : next;
  }

  // The followers take in one sample's peak and give the gain to apply, as a factor.
  float follow(float peak, float strike, float ring) {
    // The loudest sample of the last 10 ms or so, so that a steady tone reads as steady.
    chunkPeak_ = std::max(chunkPeak_, peak);
    if (++count_ == kChunk) {
      count_ = 0;
      chunks_[at_] = chunkPeak_;
      at_ = (at_ + 1) % kChunks;
      held_ = 0;
      for (float v : chunks_) held_ = std::max(held_, v);
      chunkPeak_ = 0;
    }
    const float level = std::max({held_, chunkPeak_, kFloor});
    half_ = level > half_ ? half_ + rise_ * (level - half_) : level;
    slow_ = level > slow_ ? slow_ + rise_ * (half_ - slow_) : level;
    tail_ = level > tail_ ? level : std::max(level, tail_ * fall_);
    const float onset = level > kFloor ? std::min(1.f, 20 * std::log10(level / slow_) / range_) : 0.f;
    const float ringing = tail_ > kFloor * 10 ? std::min(1.f, 20 * std::log10(tail_ / level) / range_) : 0.f;
    const float db = strike * onset + ring * ringing;
    gain_ += 0.04f * (db - gain_);   // about half a millisecond, so that no step is heard
    return dbToGain(gain_);
  }

  // Straight up to half the ceiling, then a tanh into it.
  static float soft(float v, float ceiling) {
    const float u = std::fabs(v) / ceiling;
    if (u <= 0.5f) return v;
    return std::copysign(ceiling * (0.5f + 0.5f * std::tanh((u - 0.5f) / 0.5f)), v);
  }

  static constexpr float kFloor = 1e-4f;   // -80 dBFS: below this nothing is a hit
  static constexpr int kChunk = 48, kChunks = 10;

  float chunks_[kChunks] = {};
  float chunkPeak_ = 0, held_ = 0, half_ = kFloor, slow_ = kFloor, tail_ = kFloor, gain_ = 0;
  int count_ = 0, at_ = 0;
  Oversampled over_[2];
  DelayLine<8> dry_[2];
  float strikeTo_ = 0, ringTo_ = 0, clipTo_ = 0, blendTo_ = 1, range_ = 12, rise_ = 0.01f, fall_ = 0.999f;
  float strike_ = 0, ring_ = 0, clip_ = 0, blend_ = 1, wet_ = 0;
  bool fresh_ = true;
};

}  // namespace gangan
