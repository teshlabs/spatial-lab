#pragma once
#include <algorithm>
#include <cmath>
#include "layout.h"

// What stands between a speaker mix and real loudspeakers: each channel's delay, level and three
// bands of tone, pink noise for naming and setting one speaker at a time, and a ceiling shared by
// all the channels so that what is turned down does not move the picture. Allocates nothing.
class SpeakerOut {
 public:
  static constexpr int kChannels = SpeakerPanner::kChannels;
  static constexpr int kMostDelay = 4800;   // 100 ms at 48 kHz
  // Pink noise at -18 dBFS RMS, the level a room is usually set up with.
  static constexpr float kNoise = 0.1259f;

  struct Trim { float delayMs = 0, gainDb = 0, lowDb = 0, midDb = 0, highDb = 0; };

  void set(int channel, const Trim& trim) {
    if (channel < 0 || channel >= kChannels) return;
    Channel& c = channels_[channel];
    c.delay = std::clamp(int(trim.delayMs * 48 + 0.5f), 0, kMostDelay);
    c.gain = std::pow(10.f, trim.gainDb / 20);
    shelf(c.band[0], 120, trim.lowDb, false);
    bell(c.band[1], 1000, trim.midDb);
    shelf(c.band[2], 8000, trim.highDb, true);
  }

  // The channel to be heard alone as noise, or -1 for the mix.
  void check(int channel) { check_ = channel; }
  int checking() const { return check_; }

  template <int Frames>
  void process(float (&out)[kChannels][Frames], int count) {
    if (check_ >= 0) {
      for (int c = 0; c < count; ++c) std::fill(out[c], out[c] + Frames, 0.f);
      if (check_ < count) pink(out[check_], Frames);
    }
    float peak = 0;
    for (int n = 0; n < count; ++n) {
      Channel& c = channels_[n];
      for (Biquad& b : c.band) b.run(out[n], Frames);
      for (int i = 0; i < Frames; ++i) {
        c.line[(at_ + i) % kLine] = out[n][i] * c.gain;
        out[n][i] = c.line[(at_ + i + kLine - c.delay) % kLine];
        peak = std::max(peak, std::fabs(out[n][i]));
      }
    }
    at_ = (at_ + Frames) % kLine;
    // Down at once, back over about 200 ms.
    const float wanted = peak > kCeiling ? kCeiling / peak : 1.f;
    const float next = wanted < held_ ? wanted : held_ + (wanted - held_) * (float(Frames) / 9600);
    for (int i = 0; i < Frames; ++i) {
      const float g = wanted < held_ ? wanted : held_ + (next - held_) * float(i + 1) / Frames;
      for (int n = 0; n < count; ++n) out[n][i] *= g;
    }
    held_ = next;
  }

 private:
  static constexpr int kLine = kMostDelay + 256;
  static constexpr float kCeiling = 0.891f;   // -1 dBFS

  struct Biquad {
    float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, s1 = 0, s2 = 0;
    void run(float* x, int n) {
      for (int i = 0; i < n; ++i) {
        const float in = x[i], out = b0 * in + s1;
        s1 = b1 * in - a1 * out + s2;
        s2 = b2 * in - a2 * out;
        x[i] = out;
      }
      if (std::fabs(s1) < 1e-18f) s1 = 0;
      if (std::fabs(s2) < 1e-18f) s2 = 0;
    }
  };
  struct Channel {
    int delay = 0;
    float gain = 1;
    Biquad band[3];
    float line[kLine] = {};
  };

  // The shelves and bell of the Audio EQ Cookbook, at 48 kHz.
  static void keep(Biquad& f, double b0, double b1, double b2, double a0, double a1, double a2) {
    f.b0 = float(b0 / a0), f.b1 = float(b1 / a0), f.b2 = float(b2 / a0);
    f.a1 = float(a1 / a0), f.a2 = float(a2 / a0);
  }
  static void shelf(Biquad& f, double hz, float db, bool high) {
    const double a = std::pow(10.0, db / 40.0), w = 2 * 3.14159265358979 * hz / 48000;
    const double c = std::cos(w), k = 2 * std::sqrt(a) * std::sin(w) / std::sqrt(2.0);
    const double s = high ? -1 : 1;
    keep(f, a * ((a + 1) - s * (a - 1) * c + k), s * 2 * a * ((a - 1) - s * (a + 1) * c),
         a * ((a + 1) - s * (a - 1) * c - k), (a + 1) + s * (a - 1) * c + k,
         s * -2 * ((a - 1) + s * (a + 1) * c), (a + 1) + s * (a - 1) * c - k);
  }
  static void bell(Biquad& f, double hz, float db) {
    const double a = std::pow(10.0, db / 40.0), w = 2 * 3.14159265358979 * hz / 48000;
    const double alpha = std::sin(w) / (2 * 0.7), c = std::cos(w);
    keep(f, 1 + alpha * a, -2 * c, 1 - alpha * a, 1 + alpha / a, -2 * c, 1 - alpha / a);
  }

  // Paul Kellet's economy filter over white noise, within 0.5 dB of pink above 40 Hz.
  void pink(float* out, int n) {
    for (int i = 0; i < n; ++i) {
      seed_ = seed_ * 1664525u + 1013904223u;
      const float white = float(seed_ >> 8) / 8388608.f - 1.f;
      pink_[0] = 0.99765f * pink_[0] + white * 0.0990460f;
      pink_[1] = 0.96300f * pink_[1] + white * 0.2965164f;
      pink_[2] = 0.57000f * pink_[2] + white * 1.0526913f;
      out[i] = (pink_[0] + pink_[1] + pink_[2] + white * 0.1848f) * (kNoise / 1.81f);
    }
  }

  Channel channels_[kChannels];
  int at_ = 0, check_ = -1;
  float held_ = 1;
  unsigned seed_ = 1;
  float pink_[3] = {};
};
