#pragma once
#include <algorithm>
#include <cmath>
#include "../../core/delay.h"
#include "../../core/math.h"
#include "../saturator/oversample.h"
#include "../saturator/saturator.h"

// Suya: three-band saturation. Fourth-order Linkwitz-Riley crossovers split the sound, each band
// is driven into one of four curves, and the bands are added back.
namespace suya {

enum Param { kHigh, kMid, kLow, kSplitLow, kSplitHigh, kPepper, kCurve, kBlend, kOutput, kParams };
enum Curve { kValve, kTape, kDiode, kFold, kCurves };
constexpr int kBands = 3;   // high, mid, low, as the heat knobs are listed

// The curves, each with a slope of one at rest, and their antiderivatives, in double so that the
// difference of two close ones keeps its figures. Valve is tanh, read from the saturator's table.
inline double shape(int curve, double v) {
  switch (curve) {
    case kTape: return v / std::sqrt(1 + v * v);
    case kDiode: return std::copysign(1 - std::exp(-std::fabs(v)), v);
    case kFold: return std::sin(v);
    default: return std::tanh(v);
  }
}

inline double area(int curve, double v, const Saturator::Table& table) {
  switch (curve) {
    case kTape: return std::sqrt(1 + v * v);
    case kDiode: return std::fabs(v) + std::exp(-std::fabs(v));
    case kFold: return -std::cos(v);
    default: return table.logCosh(v);
  }
}

// One second-order state-variable section (Butterworth), giving low-pass, band and high-pass.
struct Section {
  float ic1 = 0, ic2 = 0;
  struct Out { float low, band, high; };
  Out tick(float a1, float a2, float a3, float x) {
    const float v3 = x - ic2, v1 = a1 * ic1 + a2 * v3, v2 = ic2 + a2 * ic1 + a3 * v3;
    ic1 = 2 * v1 - ic1;
    ic2 = 2 * v2 - ic2;
    return {v2, v1, x - kDamping * v1 - v2};
  }
  static constexpr float kDamping = 1.41421356f;
};

struct Split {
  float a1 = 1, a2 = 0, a3 = 0;
  void set(float hz) {
    const float g = std::tan(kPi * hz / 48000.f);
    a1 = 1 / (1 + g * (g + Section::kDamping));
    a2 = g * a1;
    a3 = g * a2;
  }
};

// Splits into three bands that add back to an all-pass, flat in level: the low band is also put
// through the all-pass the upper split makes, so that all three turn alike.
class Crossover {
 public:
  void clear() { *this = Crossover(); }

  void tick(const Split& lower, const Split& upper, float x, float out[kBands]) {
    const Section::Out first = s_[0].tick(lower.a1, lower.a2, lower.a3, x);
    float low = s_[1].tick(lower.a1, lower.a2, lower.a3, first.low).low;
    const float rest = s_[2].tick(lower.a1, lower.a2, lower.a3, first.high).high;
    const Section::Out second = s_[3].tick(upper.a1, upper.a2, upper.a3, rest);
    out[1] = s_[4].tick(upper.a1, upper.a2, upper.a3, second.low).low;
    out[0] = s_[5].tick(upper.a1, upper.a2, upper.a3, second.high).high;
    out[2] = low - 2 * Section::kDamping * s_[6].tick(upper.a1, upper.a2, upper.a3, low).band;
  }

 private:
  Section s_[7];
};

class Suya {
 public:
  void clear() {
    for (auto& c : split_) c.clear();
    for (auto& channel : over_)
      for (auto& o : channel) o.clear();
    for (auto& channel : last_)
      for (Last& l : channel) l = Last();
    dc_[0] = dc_[1] = dcIn_[0] = dcIn_[1] = 0;
    dry_[0].clear();
    dry_[1].clear();
    fresh_ = true;
  }

  void set(const float* p) {
    const auto limit = [](float v, float low, float high) { return std::min(high, std::max(low, v)); };
    curveTo_ = int(limit(p[kCurve], 0, kCurves - 1) + 0.5f);
    const float pepper = limit(p[kPepper], 0, 1);
    bias_ = 0.8f * pepper;
    blend_ = limit(p[kBlend], 0, 1);
    for (int b = 0; b < kBands; ++b) heatTo_[b] = limit(p[kHigh + b], 0, 36);
    stale_ = true;
    lowTo_ = limit(p[kSplitLow], 60, 800);
    highTo_ = limit(p[kSplitHigh], 1000, 10000);
    outputTo_ = dbToGain(limit(p[kOutput], -18, 18));
  }

  // Runs over one or two channels in place, `n` samples at most a block. `factor` is 2 or 4. The
  // sound comes out Oversampled::latency(factor) samples late, also when it is off or at rest, so
  // that switching does not move it.
  void process(float* const* x, int channels, int n, int factor, const Oversampled::Filters& filters,
               const Saturator::Table& table, bool on) {
    bool engaged = false;
    for (int b = 0; b < kBands; ++b) engaged = engaged || (on && blend_ > 0 && (heatTo_[b] > 0 || heat_[b] > 0));
    const float gainTo = on ? outputTo_ : 1.f;
    const int late = Oversampled::latency(factor);
    if (fresh_) {
      curve_ = curveTo_;
      for (int b = 0; b < kBands; ++b) heat_[b] = heatTo_[b];
      low_ = lowTo_;
      high_ = highTo_;
      output_ = gainTo;
      bias0_ = bias_;
      wet_ = engaged ? 1.f : 0.f;
      stale_ = true;
    }
    aim();
    if (fresh_) {
      for (int b = 0; b < kBands; ++b) now_[b] = to_[b];
      fresh_ = false;
    }
    const float wetTo = engaged ? 1.f : 0.f;
    const float outputFrom = output_;
    const bool resting = wet_ == 0 && wetTo == 0;
    // Splits move a part of the way each block, in ratio, so that a jump is a sweep.
    low_ *= std::pow(lowTo_ / low_, 0.25f);
    high_ *= std::pow(highTo_ / high_, 0.25f);
    Split lower, upper;
    lower.set(low_);
    upper.set(high_);
    const float wetFrom = wet_;
    // Only a lopsided curve leaves a level that does not move, so only then is it taken out.
    const float blockFrom = bias0_ > 0 ? 1.f : 0.f, blockTo = bias_ > 0 ? 1.f : 0.f;
    // What the curve gives at rest, taken off so that silence stays silence.
    // Worked out as the loop works it out, so that the two cancel to nothing.
    const auto rest = [&](float bias) { return float(curve_ == kValve ? table.tanh(bias) : shape(curve_, bias)); };
    const float restFrom = rest(bias0_), restTo = rest(bias_);
    float heardIn = 0, heardOut = 0;
    for (int c = 0; c < channels; ++c)
      for (int i = 0; i < n; ++i) {
        const float t = float(i + 1) / float(n);
        float band[kBands];
        dry_[c].push(x[c][i]);
        const float dry = dry_[c].read(late);
        const float gain = outputFrom + (gainTo - outputFrom) * t;
        // The crossover runs at rest too, so that it has no start of its own to be heard.
        heardIn = std::max(heardIn, std::fabs(x[c][i]));
        split_[c].tick(lower, upper, x[c][i], band);
        if (resting) {
          // At rest the sound goes by untouched, whatever the crossover would do to its phase.
          x[c][i] = dry * gain;
          continue;
        }
        float sum = 0;
        const float bias = bias0_ + (bias_ - bias0_) * t, still = restFrom + (restTo - restFrom) * t;
        for (int b = 0; b < kBands; ++b) {
          const float amount = now_[b].amount + (to_[b].amount - now_[b].amount) * t;
          const float drive = now_[b].drive + (to_[b].drive - now_[b].drive) * t;
          const float level = now_[b].level + (to_[b].level - now_[b].level) * t;
          Last& last = last_[c][b];
          sum += over_[c][b].tick(filters, factor, band[b], [&](float v) {
            // The curve is averaged over each step (antiderivative anti-aliasing).
            const double u = double(drive) * v + bias;
            const double now = area(curve_, u, table);
            const double step = u - last.u;
            // With nothing before it, or nothing on the same curve, a point stands for itself.
            const bool follows = curve_ == last.curve;
            const double middle = follows ? 0.5 * (u + last.u) : u;
            const double shaped = follows && std::fabs(step) > 1e-4 ? (now - last.area) / step
                                  : curve_ == kValve                ? table.tanh(middle)
                                                                    : shape(curve_, middle);
            last = {u, now, curve_};
            return v + amount * ((float(shaped) - still) * level - v);
          });
        }
        // A 10 Hz high-pass takes out the level Pepper leaves.
        dc_[c] = sum - dcIn_[c] + kDcPole * dc_[c];
        dcIn_[c] = sum;
        const float y = sum + (blockFrom + (blockTo - blockFrom) * t) * (dc_[c] - sum);
        const float wet = wetFrom + (wetTo - wetFrom) * t;
        x[c][i] = (dry + wet * (y - dry)) * gain;
        heardOut = std::max(heardOut, std::fabs(x[c][i]));
      }
    for (int b = 0; b < kBands; ++b) now_[b] = to_[b];
    // A band brought to the plain sound can take another curve without a step.
    if (curve_ != curveTo_) {
      curve_ = curveTo_;
      stale_ = true;
    }
    output_ = gainTo;
    bias0_ = bias_;
    wet_ = wetTo;
    // Once the tail has died away, what is left in the filters is dropped: it would only sink
    // into denormal numbers, which are slow.
    if (heardIn == 0 && heardOut < 1e-7f) {
      for (int c = 0; c < channels; ++c) std::fill(x[c], x[c] + n, 0.f);
      settle();
    }
    if (wet_ == 0) settle();
  }

  // The gain that keeps a sine of -18 dBFS as loud through the driven curve as it was.
  float levelFor(float drive) const {
    constexpr int kPoints = 32;
    constexpr float kReference = 0.1778f;   // a peak of -15 dBFS, -18 dBFS RMS
    float mean = 0, square = 0;
    for (int i = 0; i < kPoints; ++i) {
      const float at = std::sin(2 * kPi * (float(i) + 0.5f) / kPoints);
      const float v = float(shape(curve_, double(drive * kReference * at + bias_)));
      mean += v;
      square += v * v;
    }
    mean /= kPoints;
    return kReference * 0.70710678f / std::sqrt(std::max(1e-12f, square / kPoints - mean * mean));
  }

 private:
  struct Band { float amount = 0, drive = 1, level = 1; };

  void settle() {
    for (auto& s : split_) s.clear();
    for (auto& channel : over_)
      for (auto& o : channel) o.clear();
    for (auto& channel : last_)
      for (Last& l : channel) l = Last();
    dc_[0] = dc_[1] = dcIn_[0] = dcIn_[1] = 0;
  }

  // Where this block is heading. The heat glides there in dB, as the level that goes with it is
  // far from a straight line in the drive.
  void aim() {
    for (int b = 0; b < kBands; ++b) {
      const float was = heat_[b];
      heat_[b] += 0.25f * (heatTo_[b] - heat_[b]);
      if (std::fabs(heatTo_[b] - heat_[b]) < 0.05f) heat_[b] = heatTo_[b];
      if (stale_ || heat_[b] != was) {
        to_[b].drive = dbToGain(heat_[b]);
        to_[b].level = levelFor(to_[b].drive);
      }
      // The curve comes in over the first 3 dB, so that no heat is exactly nothing.
      to_[b].amount = curve_ == curveTo_ ? blend_ * std::min(1.f, heat_[b] / 3) : 0.f;
    }
    stale_ = false;
  }
  static constexpr float kDcPole = 0.998692f;

  // The last point put into a band's curve.
  struct Last { double u = 0, area = 0; int curve = -1; };

  Crossover split_[2];
  Oversampled over_[2][kBands];
  DelayLine<8> dry_[2];
  Last last_[2][kBands];
  float dc_[2] = {}, dcIn_[2] = {};
  Band to_[kBands], now_[kBands];
  float heatTo_[kBands] = {}, heat_[kBands] = {};
  float blend_ = 1;
  bool stale_ = true;   // the levels need working out again
  int curve_ = kValve, curveTo_ = kValve;
  float bias_ = 0, bias0_ = 0;
  float lowTo_ = 200, highTo_ = 3000, low_ = 200, high_ = 3000;
  float outputTo_ = 1, output_ = 1, wet_ = 0;
  bool fresh_ = true;
};

}  // namespace suya
