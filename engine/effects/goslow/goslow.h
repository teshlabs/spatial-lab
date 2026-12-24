#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include "../../core/math.h"

// Go Slow: sixteen steps that say how the song moves past. Each step plays on, at half speed,
// winds down, plays backwards or jumps ahead, and the whole pattern begins again in time with
// the song at its loop point.
//
// Where it reads from is worked out from the song time alone: an offset, in samples, between the
// part of the song heard and the song time. So the same moment always sounds the same, however it
// is reached, and the drawn curve is what is played.
namespace goslow {

enum Step { kGo, kHalf, kStop, kBack, kSkip };
constexpr int kSteps = 16;
enum Param {
  kFirstStep = 0,
  kSmooth = kSteps,  // ms over which joins are crossed
  kGate,             // share of each step heard
  kSwing,            // where the second step of a pair falls, 0.5 to 0.75
  kDrop,             // semitones the pitch falls over a Stop
  kWander,           // degrees each step moves from the sound's place
  kBlend,
  kLength,           // step length as a choice, for the face
  kSamples,          // and as samples at the song's tempo, which the app works out
  kParams
};
// The longest a step can be: a quarter note at 40 beats a minute.
constexpr int kMaxStep = 72000;
// How far ahead of the song time it can read, and how far behind. A power of two holds both.
constexpr int kMaxAhead = 96000;
constexpr int kMemory = 1 << 19;                    // 10.9 s
constexpr int kMaxBehind = kMemory - kMaxAhead - 512;

struct Pattern {
  uint8_t step[kSteps] = {};
  float swing = 0.5f, drop = -24;
  int samples = 6000;
  double start[kSteps + 1] = {}, slipped[kSteps + 1] = {};

  int length() const { return samples * kSteps; }

  // Works out where each step starts and how far the song has slipped by then. Steps go in
  // pairs, and swing moves the second of each. To be called once the rest is set.
  void prepare() {
    for (int k = 0; k <= kSteps; ++k)
      start[k] = (k / 2) * 2.0 * samples + (k % 2 ? double(swing) * 2.0 * samples : 0);
    slipped[0] = 0;
    for (int k = 0; k < kSteps; ++k) slipped[k + 1] = slipped[k] + moved(k, duration(k)) - duration(k);
  }
  double duration(int k) const { return start[k + 1] - start[k]; }

  // How far into the song step k moves in its first `t` samples.
  double moved(int k, double t) const {
    switch (step[k]) {
      case kHalf: return 0.5 * t;
      case kBack: return -t;
      case kStop: {
        // The rate falls from 1 to 2^(drop/12) by the step's end, evenly in pitch.
        const double fall = double(drop) / 12 * 0.6931471805599453 / duration(k);
        return (std::exp(fall * t) - 1) / fall;
      }
      case kSkip: return duration(k) + t;       // past one step, then on as usual
      default: return t;
    }
  }

  // Step k's own course at `u` samples into the pattern, carried on past its end or before its
  // start where a join is crossed. Offsets add up from step to step, so a pattern that lags stays
  // lagging until the loop brings it home.
  double course(int k, double u) const {
    const double t = u - start[k];
    return limit(slipped[k] + moved(k, t) - t);
  }
  // The offset at `u`, and the step `u` is in.
  double offset(double u, int& k) const {
    for (k = 0; k + 1 < kSteps && u >= start[k + 1]; ++k) {}
    return course(k, u);
  }
  static double limit(double v) { return std::min(double(kMaxAhead), std::max(-double(kMaxBehind), v)); }

  // The furthest ahead of the song time the pattern ever reads, which is how much earlier the
  // sound has to be fed.
  int ahead() const {
    double most = 0;
    // The offset moves one way within a step, so it is furthest at one end or the other.
    for (int k = 0; k < kSteps; ++k) most = std::max({most, course(k, start[k]), course(k, start[k + 1])});
    return int(std::ceil(most));
  }
};

inline float kept(int k, float v) {
  if (k < kSteps) return std::min(4.f, std::max(0.f, v));
  static constexpr float low[kParams - kSteps] = {1, 0.1f, 0.5f, -48, 0, 0, 0, 750};
  static constexpr float high[kParams - kSteps] = {60, 1, 0.75f, -1, 180, 1, 3, float(kMaxStep)};
  return std::min(high[k - kSteps], std::max(low[k - kSteps], v));
}

// What a sound keeps while it has Go Slow: what has gone past, on two channels. Only what has
// been written since its Slow started is ever read, so it needs no clearing.
struct Memory {
  float data[2][kMemory];
  void clear() {}
};

class Slow {
 public:
  void attach(Memory* memory) { memory_ = memory; }
  Memory* memory() const { return memory_; }
  void clear() {
    Memory* m = memory_;
    *this = Slow();
    memory_ = m;
  }

  void set(const float* p) {
    Pattern next;
    for (int k = 0; k < kSteps; ++k) next.step[k] = uint8_t(kept(k, p[k]) + 0.5f);
    next.swing = kept(kSwing, p[kSwing]);
    next.drop = kept(kDrop, p[kDrop]);
    next.samples = int(kept(kSamples, p[kSamples]) + 0.5f);
    next.prepare();
    pattern_ = next;
    // When it needs less read ahead, the host goes back over that much of the song and feeds it
    // again, so what is kept goes back with it.
    const int ahead = pattern_.ahead();
    const int again = std::min(filled_, std::max(0, ahead_ - ahead));
    write_ = (write_ - again) & (kMemory - 1);
    filled_ -= again;
    ahead_ = ahead;
    smooth_ = int(kept(kSmooth, p[kSmooth]) * 48);
    gate_ = kept(kGate, p[kGate]);
    wanderTo_ = kept(kWander, p[kWander]) * kPi / 180;
    blendTo_ = kept(kBlend, p[kBlend]);
  }

  // Samples it has to be fed early. It does not change when switched off, so nothing moves.
  int latency() const { return ahead_ + 2; }
  // Radians the sound is to be turned by for the step now heard.
  float wander() const { return turn_; }
  // The step now heard and its offset in seconds, for the face.
  int step() const { return step_; }
  float offset() const { return float(offset_ / 48000); }

  // One block of one or two channels in place. `time` is the song time, in samples, of the first
  // sample that comes out.
  void process(float* const* x, int channels, int n, double time, bool on) {
    if (!memory_) return;
    const float wetTo = on ? 1.f : 0.f;
    if (fresh_) {
      fresh_ = false;
      wet_ = wetTo;
      blend_ = blendTo_;
      wander_ = wanderTo_;
    }
    const float wetFrom = wet_, blendFrom = blend_;
    wet_ = wetTo;
    blend_ += 0.25f * (blendTo_ - blend_);
    wander_ += 0.25f * (wanderTo_ - wander_);
    const int late = latency();
    const int length = pattern_.length();
    for (int i = 0; i < n; ++i) {
      const float t = float(i + 1) / float(n);
      const float wet = (wetFrom + (wet_ - wetFrom) * t) * (blendFrom + (blend_ - blendFrom) * t);
      for (int c = 0; c < channels; ++c) memory_->data[c][write_] = x[c][i];
      filled_ = std::min(kMemory, filled_ + 1);
      double u = std::fmod(time + i, double(length));
      if (u < 0) u += length;
      int k;
      const double offset = pattern_.offset(u, k);
      // Joins: for a while after a step begins, the step before is carried on and faded out.
      const double since = u - pattern_.start[k];
      const int before = (k + kSteps - 1) % kSteps;
      // Across the loop point the step before is the last of the pattern, carried on past its end.
      const double earlier = k ? pattern_.course(before, u) : pattern_.course(before, u + length);
      const double fade = std::min(double(smooth_), 0.5 * pattern_.duration(k));
      float in = 1;
      if (since < fade) in = float(0.5 - 0.5 * std::cos(3.141592653589793 * since / fade));
      // The gate: each step sounds for its share of it, eased at both ends.
      float open = 1;
      if (gate_ < 0.999f) {
        const double shut = double(gate_) * pattern_.duration(k);
        const double ease = std::max(48.0, std::min(double(smooth_), 0.25 * shut));
        const double edge = std::min(since, shut - since);
        open = float(std::min(1.0, std::max(0.0, edge / ease)));
      }
      for (int c = 0; c < channels; ++c) {
        float y = read(c, late, offset);
        if (in < 1) y = read(c, late, earlier) * (1 - in) + y * in;
        y *= open;
        const float dry = read(c, late, 0);
        x[c][i] = dry + wet * (y - dry);
      }
      write_ = (write_ + 1) & (kMemory - 1);
      step_ = k;
      offset_ = offset;
    }
    // Each step stands somewhere of its own, the same every time round.
    const float to = on ? kStands[step_] * wander_ : 0.f;
    turn_ += std::min(1.f, float(n) / float(std::max(n, smooth_))) * (to - turn_);
  }

 private:
  // Scattered between -1 and 1, the same every time.
  static constexpr float kStands[kSteps] = {0,     0.62f, -0.41f, 0.88f, -0.77f, 0.23f, -0.94f, 0.51f,
                                            -0.18f, 0.97f, -0.66f, 0.35f, -0.88f, 0.74f, -0.29f, 0.12f};

  // The sample `offset` away from the song time, between samples by a line. The newest sample in
  // memory is `late` ahead of the song time.
  float read(int c, int late, double offset) const {
    const double back = std::max(0.0, double(late) - offset);
    const int n = int(back);
    if (n + 1 >= filled_) return 0;              // from before it started
    const float f = float(back - n);
    const float a = memory_->data[c][(write_ - n) & (kMemory - 1)];
    const float b = memory_->data[c][(write_ - n - 1) & (kMemory - 1)];
    return a + f * (b - a);
  }

  Memory* memory_ = nullptr;
  Pattern pattern_;
  int ahead_ = 0, smooth_ = 576, write_ = 0, filled_ = 0, step_ = 0;
  float gate_ = 1, blend_ = 1, blendTo_ = 1, wet_ = 1, wander_ = 0, wanderTo_ = 0, turn_ = 0;
  double offset_ = 0;
  bool fresh_ = true;
};

}  // namespace goslow
