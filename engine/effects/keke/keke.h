#pragma once
#include <algorithm>
#include <cmath>
#include "../../core/delay.h"
#include "../../core/math.h"

// Keke: three copies of a sound that move, each heard from its own place beside it. The engine
// places them and the sound they are blended with.
//
// Chorus is a slowly varied delay. Flanger is a short one added to the sound it delays. Phaser is
// six first-order all-passes added to what went in. Rotary is a horn going round: the path to
// the ear gets longer and shorter, and it is louder and brighter as it comes by.
namespace keke {

enum Param { kMode, kSpeed, kDepth, kApart, kOrbit, kFeedback, kLean, kBassSkip, kBlend, kFast, kNote, kParams };
enum Mode { kChorus, kPhaser, kFlanger, kRotary };
constexpr int kVoices = 3;
// Rotary's fast speed is this many times its slow one, up to the 10 Hz that Speed reaches.
constexpr float kFastBy = 8;

inline float kept(int k, float v) {
  static constexpr float low[kParams] = {0, 0.02f, 0, 0, 0, -0.95f, 0, 20, 0, 0, 0};
  static constexpr float high[kParams] = {3, 10, 1, 120, 180, 0.95f, 1, 1000, 1, 1, 8};
  return std::min(high[k], std::max(low[k], v));
}

class Keke {
 public:
  void clear() { *this = Keke(); }

  void set(const float* p) {
    const int mode = int(kept(kMode, p[kMode]) + 0.5f);
    if (mode != mode_) switching_ = true;
    next_ = mode;
    for (int k = 0; k < kParams; ++k) to_[k] = kept(k, p[k]);
  }

  // Whether anything of it is to be heard.
  bool blended() const { return to_[kBlend] > 0 || blend_ > 0; }

  // One block of `channels` of the sound. Writes the three voices, and into `rest` what is left
  // where the sound is: itself at blend nothing, and always what lies below Bass skip.
  void process(const float* const* x, int channels, float voices[kVoices][128], float rest[][128]) {
    if (fresh_) {
      fresh_ = false;
      switching_ = false;
      mode_ = next_;
      for (int k = 0; k < kParams; ++k) now_[k] = to_[k];
      rate_ = target();
      blend_ = now_[kBlend];
      fade_ = 0;
      made_ = level(blend_);
    }
    for (int k : {kDepth, kApart, kOrbit, kFeedback, kLean, kBlend}) glide(now_[k], to_[k], 0.25f);
    glide(now_[kBassSkip], to_[kBassSkip], 0.25f);
    // A change of mode fades the voices out, and they come in again slowly enough that the delay
    // lines, which they read some milliseconds back, have filled.
    if (switching_ && fade_ == 0) {
      mode_ = next_;
      switching_ = false;
      clearFilters();
    }
    const float fadeTo = switching_ ? 0.f : std::min(1.f, fade_ + kFadeIn);
    const float fadeFrom = fade_;
    fade_ = fadeTo;
    // Rotary's rotor takes about a second to change speed, and longer to slow than to gather.
    if (mode_ == kRotary) {
      const float to = target();
      rate_ += (to > rate_ ? 0.0027f : 0.0018f) * (to - rate_);
    } else {
      glide(rate_, target(), 0.25f);
    }

    const float blendFrom = blend_;
    blend_ = now_[kBlend];
    // Glided, since it takes what stays with it when the mode changes.
    const float madeFrom = made_;
    glide(made_, level(blend_), 0.2f);
    const float depth = now_[kDepth], feedback = now_[kFeedback];
    const float keep = std::sqrt(1 - feedback * feedback);   // so that feedback leaves the level
    const float split = 1 - std::exp(-2 * kPi * now_[kBassSkip] / 48000);
    const float tilt = 2 * now_[kLean] - 1;
    const float low = dbToGain(-6 * tilt), high = dbToGain(6 * tilt);
    const float apart = now_[kApart] / 360;
    for (int i = 0; i < 128; ++i) {
      const float t = float(i + 1) / 128;
      const float blend = blendFrom + (blend_ - blendFrom) * t;
      const float fade = fadeFrom + (fade_ - fadeFrom) * t;
      // Equal power between what stays and the three together.
      const float made = madeFrom + (made_ - madeFrom) * t;
      const float stays = std::cos(blend * kPi / 2) * made, moves = std::sin(blend * kPi / 2) * kEach * fade * made;
      float sum = 0;
      for (int c = 0; c < channels; ++c) {
        const float in = x[c][i];
        low_[c] += split * (in - low_[c]);
        // Below Bass skip the sound stays whole; above it, it gives way to the voices.
        rest[c][i] = in + (stays - 1) * (in - low_[c]);
        sum += in - low_[c];
      }
      const float in = sum / float(channels);
      phase_ += rate_ / 48000;
      if (phase_ >= 1) phase_ -= 1;
      for (int v = 0; v < kVoices; ++v) {
        float y = voice(v, in, phase_ + apart * float(v), depth, feedback, keep);
        tone_[v] += kTiltStep * (y - tone_[v]);
        y = low * tone_[v] + high * (y - tone_[v]);
        voices[v][i] = moves * y;
      }
    }
  }

  float orbit() const { return (fresh_ ? to_[kOrbit] : now_[kOrbit]) * kPi / 180; }
  // Where each voice is in its turn, 0 to 1, for the face.
  float turn(int v) const {
    const float at = phase_ + now_[kApart] / 360 * float(v);
    return at - std::floor(at);
  }

 private:
  static constexpr float kEach = 0.57735027f;   // one of three, by power
  static constexpr float kTiltStep = 0.123f;    // a one-pole at 1 kHz
  static constexpr int kSections = 6;
  static constexpr float kFadeIn = 1.f / 12;    // per block: 32 ms

  static void glide(float& now, float to, float step) {
    now += step * (to - now);
    if (std::fabs(to - now) < 1e-4f) now = to;
  }
  float target() const { return std::min(10.f, to_[kSpeed] * (next_ == kRotary && to_[kFast] > 0.5f ? kFastBy : 1.f)); }

  // What has to be made up so that the level at the ears stays as it was, found by measuring
  // there (test_keke.cpp). A phaser's and a flanger's voices carry the sound itself, and add to
  // it and each other; the less, the further round the outer two stand.
  float level(float blend) const {
    const float half = now_[kOrbit] * kPi / 360;
    const float ahead = std::cos(half) * std::cos(half), behind = 1 - ahead;
    float db = 0;
    switch (mode_) {
      case kPhaser: db = blend * (4 * ahead + (1 - blend) * (10 + 1.4f * ahead)); break;
      case kFlanger: db = blend * (2.7f * ahead + (1 - blend) * (8.8f + 1.9f * ahead)); break;
      case kRotary: db = 0.8f * blend; break;
      default: db = -2 * blend * behind * behind; break;
    }
    return dbToGain(-db);
  }

  void clearFilters() {
    for (auto& v : last_) v = 0;
    for (auto& voice : all_) for (auto& s : voice) s = 0;
    for (auto& s : horn_) s = 0;
  }

  // The delay line `ms` milliseconds back, between samples by a cubic through four of them.
  float back(int v, float ms) const {
    const float at = std::max(1.f, ms * 48);
    const int n = int(at);
    const float f = at - float(n);
    const float a = line_[v].read(n - 1), b = line_[v].read(n), c = line_[v].read(n + 1), d = line_[v].read(n + 2);
    return b + 0.5f * f * (c - a + f * (2 * a - 5 * b + 4 * c - d + f * (3 * (b - c) + d - a)));
  }

  // `keep` scales what has been round the feedback, which is louder for it.
  float voice(int v, float in, float turn, float depth, float feedback, float keep) {
    const float wave = std::sin(2 * kPi * turn);
    switch (mode_) {
      case kPhaser: {
        // The all-passes' corner sweeps in octaves from about 200 Hz to 4 kHz.
        const float hz = 900 * std::exp2(2.2f * depth * wave);
        const float g = std::tan(kPi * hz / 48000), a = (g - 1) / (g + 1);
        float y = in + feedback * last_[v];
        const float fed = y;
        for (int s = 0; s < kSections; ++s) {
          const float out = a * y + all_[v][s];
          all_[v][s] = y - a * out;
          y = out;
        }
        last_[v] = y;
        line_[v].push(in);   // kept filled, for when the mode changes
        return 0.6f * keep * (fed + y);
      }
      case kFlanger: {
        const float ms = 0.25f + 2.5f * (1 + depth * wave);
        const float delayed = back(v, ms);
        const float fed = in + feedback * delayed;
        line_[v].push(fed);
        return 0.70710678f * (in + keep * delayed);
      }
      case kRotary: {
        // The horn: its path 0.5 ms longer and shorter, and by the far side quieter and duller.
        const float facing = std::cos(2 * kPi * turn);
        const float delayed = back(v, 1.5f - 0.5f * depth * facing);
        line_[v].push(in + feedback * delayed);
        const float step = 0.25f + 0.55f * (1 + depth * facing) / 2 + 0.2f * (1 - depth);
        horn_[v] += std::min(1.f, step) * (delayed - horn_[v]);
        // Made up for what being duller and further off takes, on average.
        return 1.48f * keep * horn_[v] * (1 - 0.3f * depth * (1 - facing));
      }
      default: {
        const float delayed = back(v, 12 + 6 * depth * wave);
        line_[v].push(in + feedback * delayed);
        return keep * delayed;
      }
    }
  }

  DelayLine<2048> line_[kVoices];
  float all_[kVoices][kSections] = {};
  float last_[kVoices] = {}, horn_[kVoices] = {}, tone_[kVoices] = {}, low_[2] = {};
  float to_[kParams] = {}, now_[kParams] = {};
  float rate_ = 1, phase_ = 0, blend_ = 0, fade_ = 1, made_ = 1;
  int mode_ = 0, next_ = 0;
  bool fresh_ = true, switching_ = false;
};

}  // namespace keke
