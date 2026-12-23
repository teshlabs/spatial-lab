#pragma once
#include <algorithm>
#include <cmath>
#include "../../core/math.h"
#include "../saturator/oversample.h"

// A compressor in the manner of FET limiters: a fixed threshold, a full-wave peak detector
// listening to what comes out, and a gain element that distorts as it works harder. See
// notes.md.
namespace danfo {

// Drive dB, output dB, attack in microseconds, release in ms, ratio (0 to 4 for 4, 8, 12, 20
// and All), mix, the detector's low cut in Hz (0 for none) and iron.
enum Param { kDrive, kOutput, kAttack, kRelease, kRatio, kMix, kBassSkip, kIron, kParams };
constexpr int kAll = 4;

class Danfo {
 public:
  void set(const float* p) {
    auto limit = [](float v, float low, float high) { return std::isfinite(v) ? std::min(high, std::max(low, v)) : low; };
    drive_.to = dbToGain(limit(p[kDrive], 0, 36));
    out_.to = dbToGain(limit(p[kOutput], -36, 0));
    mix_.to = limit(p[kMix], 0, 1);
    iron_.to = limit(p[kIron], 0, 1);
    const float attackUs = limit(p[kAttack], 20, 800), releaseMs = limit(p[kRelease], 50, 1100);
    const int ratio = int(limit(p[kRatio], 0, float(kAll)));
    // Higher ratios start a little higher, as they do on the hardware of this kind.
    static constexpr float kThreshold[5] = {-10, -9, -8, -7, -6};
    static constexpr float kSlope[5] = {3, 7, 11, 19, 19};   // ratio - 1
    threshold_.to = kThreshold[ratio];
    slope_.to = kSlope[ratio];
    all_.to = ratio == kAll ? 1.f : 0.f;
    attackKeep_ = float(std::exp(-1.0 / (1e-6 * attackUs * kRate)));
    release_ = float(1 - std::exp(-1.0 / (1e-3 * releaseMs * kRate)));
    const float bass = limit(p[kBassSkip], 0, 300);
    skipping_ = bass >= 20;
    if (skipping_) {
      // A second-order Butterworth high-pass (Simper's trapezoidal state-variable filter).
      const float g = std::tan(kPi * bass / 48000.f), k = kSqrt2;
      skip1_ = 1 / (1 + g * (g + k));
      skip2_ = g * skip1_;
      skip3_ = g * skip2_;
    }
  }

  void clear() {
    for (Side& s : side_) s = Side();
    reduction_ = 0;
    onset_ = 0;
    meter_ = 0;
    fresh_ = true;
  }

  // The most reduction, in dB, since this was last asked.
  float takeReduction() {
    const float most = meter_;
    meter_ = reduction_;
    return most;
  }

  // Runs over one or two channels in place. Both are turned down alike, so that nothing moves.
  // `trace`, if given, takes the reduction at each sample.
  void process(float* const* x, int channels, int n, const Oversampled::Filters& filters, float* trace = nullptr) {
    if (fresh_) {
      drive_.now = drive_.to;
      out_.now = out_.to;
      mix_.now = mix_.to;
      iron_.now = iron_.to;
      threshold_.now = threshold_.to;
      slope_.now = slope_.to;
      all_.now = all_.to;
      fresh_ = false;
    }
    for (int i = 0; i < n; ++i) {
      const float drive = drive_.step(), out = out_.step(), mix = mix_.step(), iron = iron_.step();
      float driven[2], peak = 0;
      for (int c = 0; c < channels; ++c) {
        driven[c] = drive * x[c][i];
        const float ear = skipping_ ? side_[c].high(skip1_, skip2_, skip3_, driven[c]) : driven[c];
        peak = std::max(peak, std::abs(ear));
      }
      // The loop is solved for this very sample, so the shortest times are what they say.
      detect(peak, threshold_.step(), slope_.step(), all_.step());
      if (trace) trace[i] = reduction_;
      const float gain = reduction_ > 0 ? dbToGain(-reduction_) : 1.f;
      meter_ = std::max(meter_, reduction_);
      // How far the FET bends the signal grows with how hard it is turning it down.
      const float bend = kBend * (1 + all_.now) * (1 - gain);
      for (int c = 0; c < channels; ++c) {
        Side& s = side_[c];
        const float clean = gain * driven[c];
        // Only what the bending adds goes through the oversampling, so that a FET at rest
        // leaves the signal exactly as it was.
        // Once the filters have rung out they are left alone, rather than decaying for ever.
        s.quiet = bend > 0 ? 0 : std::min(s.quiet + 1, kRungOut + 1);
        float added = 0;
        if (s.quiet < kRungOut) {
          added = s.over.tick(filters, 2, driven[c], [&](float v) {
            const float z = std::max(-2.f, std::min(2.f, gain * v));
            return -bend * z * z + 2 * bend * bend * z * z * z;
          });
          // The squared part sits on a steady offset, which is taken out.
          s.offset += kOffsetPole * (added - s.offset);
          added -= s.offset;
        } else if (s.quiet == kRungOut) {
          s.over.clear();
          s.offset = 0;
        }
        float y = clean + added;
        if (iron > 0) y = transformer(s, y, iron);
        y *= out;
        x[c][i] += mix * (y - x[c][i]);
      }
    }
    for (Side& s : side_) s.flush();
    if (reduction_ < 1e-5f) reduction_ = 0;
    if (onset_ < 1e-6f) onset_ = 0;
  }

 private:
  static constexpr double kRate = 48000;
  static constexpr float kPi = 3.14159265f;
  static constexpr float kSqrt2 = 1.41421356f;
  static constexpr float kBend = 0.07f;
  static constexpr float kOffsetPole = 0.00065f;   // a high-pass at 5 Hz
  static constexpr int kRungOut = 512;             // samples

  // A setting that glides to a new value over a few milliseconds.
  struct Glide {
    float now = 0, to = 0;
    float step() {
      if (now != to) {
        now += 0.008f * (to - now);
        if (std::abs(to - now) < 1e-6f) now = to;
      }
      return now;
    }
  };

  struct Side {
    float ic1 = 0, ic2 = 0;   // its low cut
    float offset = 0, low = 0, rumble = 0, top = 0;
    int quiet = 512;
    Oversampled over;

    float high(float a1, float a2, float a3, float v0) {
      const float v3 = v0 - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
      ic1 = 2 * v1 - ic1;
      ic2 = 2 * v2 - ic2;
      return v0 - kSqrt2 * v1 - v2;
    }

    void flush() {
      for (float* v : {&ic1, &ic2, &offset, &low, &rumble, &top})
        if (!(std::abs(*v) > 1e-18f)) *v = 0;
    }
  };

  // The output transformer: the low end saturates softly and both ends of the band are eased.
  static float transformer(Side& s, float y, float iron) {
    s.low += 0.0195f * (y - s.low);   // below about 150 Hz
    y += iron * (std::tanh(1.5f * s.low) / 1.5f - s.low);
    s.rumble += 0.0013f * (y - s.rumble);   // a high-pass at 10 Hz
    y -= iron * s.rumble;
    s.top += 0.86f * (y - s.top);           // a gentle roll-off above 15 kHz
    return y + 0.5f * iron * (s.top - y);
  }

  // Moves the reduction on by one sample. The detector reads the output, which is
  // the input less the reduction being looked for, so the two are solved together.
  void detect(float peak, float threshold, float slope, float all) {
    const float over = peak > 1e-9f ? gainToDb(peak) - threshold : -200.f;
    // All buttons in: the ratio climbs with the reduction, and the attack starts slow and
    // quickens, so that the start of a hit gets through.
    float keep = attackKeep_;
    if (all > 0) {
      slope += all * (11 + 24 * (1 - std::exp(-reduction_ / 3)) - slope);
      onset_ += 0.014f * ((over > reduction_ ? 1.f : 0.f) - onset_);   // about 1.5 ms
      keep = 1 - (1 - keep) * (1 - 0.88f * all * (1 - onset_));
    }
    if (slope * (over - reduction_) > reduction_) {
      // The rate inside the loop that gives the labelled time outside it.
      const float a = (1 - keep) / (1 + slope * keep);
      reduction_ = (reduction_ * (1 - a) + a * slope * over) / (1 + a * slope);
      return;
    }
    const float loose = reduction_ * (1 - release_);
    reduction_ = over > loose ? (loose + release_ * slope * over) / (1 + release_ * slope) : loose;
  }

  Glide drive_, out_, mix_, iron_, threshold_, slope_, all_;
  float attackKeep_ = 0, release_ = 0;
  bool skipping_ = false;
  float skip1_ = 0, skip2_ = 0, skip3_ = 0;
  float reduction_ = 0, onset_ = 0, meter_ = 0;
  Side side_[2];
  bool fresh_ = true;
};

}  // namespace danfo
