#pragma once
#include <algorithm>
#include <cmath>
#include "math.h"

// Stereo look-ahead limiter that also watches the peaks between samples (true peak).
// It is the last thing before the headphones, so it never lets a bad value through.
class Limiter {
 public:
  static constexpr int kLook = 240;                        // 5 ms at 48 kHz
  static constexpr int kTaps = 48;                         // per phase of the 4x peak detector
  static constexpr int kLatency = kTaps / 2 + kLook - 1;

  Limiter() {
    for (int p = 1; p < 4; ++p) {
      double sum = 0;
      for (int i = 0; i < kTaps; ++i) {
        const double t = i - (kTaps / 2 - 1) - p / 4.0;     // distance from the point being estimated
        const double s = std::sin(3.141592653589793 * t) / (3.141592653589793 * t);
        const double w = 0.5 + 0.5 * std::cos(3.141592653589793 * t / (kTaps / 2));
        taps_[p - 1][i] = float(s * w);  sum += s * w;
      }
      for (float& v : taps_[p - 1]) v = float(v / sum);
    }
    release_ = 1.f - std::exp(-1.f / (0.1f * 48000.f));
    reset();
  }

  void setCeilingDb(float db) { ceiling_ = dbToGain(db); }
  void setReleaseMs(float ms) { release_ = 1.f - std::exp(-1.f / (0.001f * ms * 48000.f)); }

  void reset() {
    for (auto& h : history_) std::fill(h, h + 2 * kTaps, 0.f);
    for (auto& d : delay_) std::fill(d, d + kDelay, 0.f);
    std::fill(box_, box_ + kLook, 1.f);
    sum_ = kLook;  env_ = 1;  head_ = tail_ = 0;  time_ = 0;
    write_ = hist_ = boxPos_ = 0;
  }

  void process(float* left, float* right, int n) {
    for (int i = 0; i < n; ++i) {
      const float l = clean(left[i]), r = clean(right[i]);
      const float peak = std::max(truePeak(0, l), truePeak(1, r));
      hist_ = (hist_ + 1) % kTaps;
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
      const int read = (write_ + kDelay - kLatency) % kDelay;
      left[i] = delay_[0][read] * gain;
      right[i] = delay_[1][read] * gain;
      write_ = (write_ + 1) % kDelay;
    }
  }

 private:
  static constexpr int kDelay = 512;
  static constexpr int kQueue = kLook + 2;
  static float clean(float x) { return std::fabs(x) < 1e4f ? x : 0.f; }   // also catches NaN

  // Largest magnitude between the sample kTaps/2 ago and the one after it.
  float truePeak(int ch, float x) {
    float* h = history_[ch];
    h[hist_] = h[hist_ + kTaps] = x;                       // doubled, so reads never wrap
    const float* old = h + hist_ + 1;
    float peak = std::fabs(old[kTaps / 2 - 1]);
    for (const auto& phase : taps_) {
      float v = 0;
      for (int i = 0; i < kTaps; ++i) v += phase[i] * old[i];
      peak = std::max(peak, std::fabs(v));
    }
    return peak;
  }

  // Set under -1 dB because the moving gain and the finite detector let a little through.
  float ceiling_ = dbToGain(-1.25f);
  float taps_[3][kTaps], history_[2][2 * kTaps], delay_[2][kDelay], box_[kLook];
  float minVal_[kQueue];
  long long minAt_[kQueue], time_ = 0;
  double sum_ = 0;
  float env_ = 1, release_ = 0;
  int head_ = 0, tail_ = 0, write_ = 0, hist_ = 0, boxPos_ = 0;
};
