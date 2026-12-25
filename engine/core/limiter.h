#pragma once
#include <algorithm>
#include <cmath>
#include "math.h"
#include "peak.h"

// Stereo look-ahead limiter that also watches the peaks between samples (true peak).
// It is the last thing before the headphones, so it never lets a bad value through. Last Bus
// Stop does the musical limiting in front of it, so here the look-ahead is short.
class Limiter {
 public:
  static constexpr int kLook = 96;                         // 2 ms at 48 kHz
  static constexpr int kTaps = 128;                        // of the peak detector
  static constexpr int kLatency = FinePeak<kTaps>::kDelay + kLook - 1;

  Limiter() {
    release_ = 1.f - std::exp(-1.f / (0.1f * 48000.f));
    reset();
  }

  // The level the output must stay under. A little is kept back, because the moving gain and
  // the finite detector let a little through.
  void setCeilingDb(float db) { ceiling_ = dbToGain(db - kMargin); }
  void setReleaseMs(float ms) { release_ = 1.f - std::exp(-1.f / (0.001f * ms * 48000.f)); }

  void reset() {
    for (auto& p : peak_) p.reset();
    for (auto& d : delay_) std::fill(d, d + kDelayLine, 0.f);
    std::fill(box_, box_ + kLook, 1.f);
    sum_ = kLook;  env_ = 1;  head_ = tail_ = 0;  time_ = 0;
    write_ = boxPos_ = 0;
  }

  void process(float* left, float* right, int n) {
    for (int i = 0; i < n; ++i) {
      const float l = clean(left[i]), r = clean(right[i]);
      const float peak = std::max(peak_[0].over(l, ceiling_), peak_[1].over(r, ceiling_));
      const float want = peak > ceiling_ ? ceiling_ / peak : 1.f;

      // Smallest wanted gain over the last kLook + 1 samples, kept in a queue of rising values.
      while (tail_ != head_ && minVal_[(tail_ + kQueue - 1) % kQueue] >= want) tail_ = (tail_ + kQueue - 1) % kQueue;
      minVal_[tail_] = want;  minAt_[tail_] = time_;  tail_ = (tail_ + 1) % kQueue;
      if (minAt_[head_] < time_ - 1 - kLook) head_ = (head_ + 1) % kQueue;
      ++time_;

      const float held = minVal_[head_];
      env_ = held < env_ ? held : env_ + release_ * (held - env_);
      // Averaging over kLook turns the step down into a ramp that ends exactly on the peak.
      sum_ += env_ - box_[boxPos_];  box_[boxPos_] = env_;  boxPos_ = (boxPos_ + 1) % kLook;
      const float gain = float(sum_ / kLook);

      delay_[0][write_] = l;  delay_[1][write_] = r;
      const int read = (write_ + kDelayLine - kLatency) % kDelayLine;
      left[i] = delay_[0][read] * gain;
      right[i] = delay_[1][read] * gain;
      write_ = (write_ + 1) % kDelayLine;
    }
  }

 private:
  static constexpr int kDelayLine = 256;
  static constexpr int kQueue = kLook + 2;
  static constexpr float kMargin = 0.2f;                   // dB
  static_assert(kLatency < kDelayLine, "the delay line holds the latency");
  static float clean(float x) { return std::fabs(x) < 1e4f ? x : 0.f; }   // also catches NaN

  FinePeak<kTaps> peak_[2];
  float ceiling_ = dbToGain(-1.f - kMargin);
  float delay_[2][kDelayLine], box_[kLook];
  float minVal_[kQueue];
  long long minAt_[kQueue], time_ = 0;
  double sum_ = 0;
  float env_ = 1, release_ = 0;
  int head_ = 0, tail_ = 0, write_ = 0, boxPos_ = 0;
};
