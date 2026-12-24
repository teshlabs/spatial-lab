#pragma once
#include <algorithm>
#include <cmath>
#include "../../core/delay.h"
#include "../../core/math.h"
#include "../saturator/oversample.h"
#include "../saturator/saturator.h"
#include "network.h"

// Palmwine: a passive valve equaliser. The network of network.h at four times the sample rate,
// its loss made up, then a valve stage.
namespace palmwine {

enum Param { kLowBoost, kLowCut, kLowPitch, kOutput, kHighBoost, kWidth, kHighPitch, kHighCut, kCutAt, kValve, kParams };

constexpr int kFactor = 4;
constexpr double kRate = 48000.0 * kFactor;

// The switched parts, low pitch first. The boost capacitors and the peak's are the Gyraf
// schematic's; the cut capacitors are fitted to the hardware curves measured in the thesis's
// appendix, as the schematic's values cut up to 1.5 times too low in pitch. Each inductor is the one
// that tunes its capacitor to the pitch marked.
constexpr double kBoostCaps[4] = {2.2e-6, 1e-6, 470e-9, 330e-9};
constexpr double kCutCaps[4] = {82e-9, 39e-9, 18e-9, 10e-9};
constexpr double kPeakHz[7] = {3000, 4000, 5000, 8000, 10000, 12000, 16000};
constexpr double kPeakCaps[7] = {15e-9, 15e-9, 10e-9, 10e-9, 6.8e-9, 6.8e-9, 3.3e-9};
constexpr double kHighCutCaps[3] = {240e-9, 150e-9, 75e-9};   // marked 5, 10 and 20 kHz

// Where a knob puts its pot: an audio taper for the low end's two, straight for the rest, as the
// Pultec EQP-1R schematic marks them.
inline double audio(double x) { return (std::pow(32.0, x) - 1) / 31; }

// The bilinear transform puts a part's frequencies a little low. Scaling the part by this puts
// `hz` where it belongs.
inline double warp(double hz) { return hz / (kRate / 3.14159265358979 * std::tan(3.14159265358979 * hz / kRate)); }

// What is on the parts for these positions of the knobs, 0 to 1, and these capacitors.
struct Knobs { double lowBoost = 0, lowCut = 0, highBoost = 0, width = 0.5, highCut = 0; };
struct Caps { double boost = kBoostCaps[2], cut = kCutCaps[2], peak = kPeakCaps[4], peakL = 0.037, high = kHighCutCaps[1]; };

inline Parts partsFor(const Knobs& k, const Caps& c) {
  constexpr double least = 1e-3;   // a pot turned to nothing still has a little
  Parts p;
  p.boostTop = 12000 * (1 - k.highBoost) + least;
  p.boostBottom = 12000 * k.highBoost + least;
  p.width = 390 + 3900 * k.width;
  p.peakC = c.peak;
  p.peakL = c.peakL;
  p.cutHighTop = 1000 * (1 - k.highCut) + least;
  p.cutHighBottom = 1000 * k.highCut + least;
  p.cutHighC = c.high;
  p.cutLow = 110000 * audio(k.lowCut) + least;
  p.cutLowC = c.cut;
  p.boostLow = 8200 * audio(k.lowBoost) + least;
  p.boostLowC = c.boost;
  return p;
}

inline Caps capsFor(int low, int high, int cut) {
  Caps c;
  c.boost = kBoostCaps[low];
  c.cut = kCutCaps[low];
  const double tuned = warp(kPeakHz[high]);
  c.peak = kPeakCaps[high] * tuned;
  c.peakL = tuned / (std::pow(2 * 3.14159265358979 * kPeakHz[high], 2) * kPeakCaps[high]);
  c.high = kHighCutCaps[cut] * warp(10000);
  return c;
}

class Palmwine {
 public:
  void clear() {
    settle();
    dry_[0].clear();
    dry_[1].clear();
    phase_ = 0;
    fresh_ = true;
  }

  void set(const float* p) {
    const auto limit = [](float v, float low, float high) { return std::min(high, std::max(low, v)); };
    const auto step = [&](int k, int most) { return int(limit(p[k], 0, float(most)) + 0.5f); };
    to_.lowBoost = limit(p[kLowBoost], 0, 10) / 10;
    to_.lowCut = limit(p[kLowCut], 0, 10) / 10;
    to_.highBoost = limit(p[kHighBoost], 0, 10) / 10;
    to_.width = limit(p[kWidth], 0, 10) / 10;
    to_.highCut = limit(p[kHighCut], 0, 10) / 10;
    capsTo_ = capsFor(step(kLowPitch, 3), step(kHighPitch, 6), step(kCutAt, 2));
    valveTo_ = limit(p[kValve], 0, 10) / 10;
    outputTo_ = dbToGain(limit(p[kOutput], -12, 12));
  }

  // Runs over one or two channels in place, `n` samples at most a block. The sound comes out
  // Oversampled::latency(kFactor) samples late, also when off or at rest.
  void process(float* const* x, int channels, int n, const Oversampled::Filters& filters,
               const Saturator::Table& table, bool on) {
    const bool engaged = on && (to_.lowBoost > 0 || to_.lowCut > 0 || to_.highBoost > 0 || to_.highCut > 0 || valveTo_ > 0 ||
                                now_.lowBoost > 0 || now_.lowCut > 0 || now_.highBoost > 0 || now_.highCut > 0 || valve_ > 0);
    const float gainTo = on ? outputTo_ : 1.f, wetTo = engaged ? 1.f : 0.f;
    if (fresh_) {
      now_ = to_;
      caps_ = capsTo_;
      valve_ = valveTo_;
      output_ = gainTo;
      wet_ = wetTo;
      stale_ = true;
      fresh_ = false;
    }
    const float gainFrom = output_, wetFrom = wet_;
    const bool resting = wetFrom == 0 && wetTo == 0;
    const int late = Oversampled::latency(kFactor);
    float heardIn = 0, heardOut = 0;
    for (int i = 0; i < n; ++i) {
      // The parts move a little every few samples: a block at a time would be heard as steps.
      if (phase_++ % kStep == 0) {
        glide();
        if (stale_ && !resting) {
          const Parts parts = partsFor(now_, caps_);
          net_[0].set(parts, kRate);
          net_[1].take(net_[0]);
          stale_ = false;
        }
      }
      const float t = float(i + 1) / float(n);
      const float gain = gainFrom + (gainTo - gainFrom) * t, wet = wetFrom + (wetTo - wetFrom) * t;
      const float valve = valve_, heard = std::min(1.f, 5 * valve);
      const double g = 0.25 + 1.75 * valve;
      rest_ = table.tanh(kBias);
      for (int c = 0; c < channels; ++c) {
        dry_[c].push(x[c][i]);
        const float dry = dry_[c].read(late);
        heardIn = std::max(heardIn, std::fabs(x[c][i]));
        if (resting) {
          x[c][i] = dry * gain;
          continue;
        }
        const float y = over_[c].tick(filters, kFactor, x[c][i], [&](float v) {
          const double plain = kLoss * net_[c].tick(v);
          return float(heard > 0 ? plain + heard * (curve(c, plain, g, table) - plain) : plain);
        });
        // The curve is lopsided, so a 10 Hz high-pass takes out the level it leaves.
        dc_[c] = y - dcIn_[c] + kDcPole * dc_[c];
        dcIn_[c] = y;
        const float shaped = y + heard * (dc_[c] - y);
        x[c][i] = (dry + wet * (shaped - dry)) * gain;
        heardOut = std::max(heardOut, std::fabs(x[c][i]));
      }
    }
    output_ = gainTo;
    wet_ = wetTo;
    // Once the tail has died away, what is left in the stores is dropped before it sinks into
    // denormal numbers.
    if (heardIn == 0 && heardOut < 1e-7f) {
      for (int c = 0; c < channels; ++c) std::fill(x[c], x[c] + n, 0.f);
      settle();
    }
    if (wet_ == 0) settle();
  }

 private:
  static constexpr float kDcPole = 0.998692f;
  static constexpr unsigned kStep = 8;      // samples between moves of the parts
  static constexpr double kGlide = 0.0165;  // how far of the way each move goes
  static constexpr double kBias = 0.35;

  // The valve: tanh taken about a point off its middle, scaled to a slope of one at rest and
  // averaged over each step (antiderivative anti-aliasing).
  double curve(int c, double x, double g, const Saturator::Table& table) {
    const double t = rest_, slope = g * (1 - t * t);
    Last& last = last_[c];
    const double now = table.logCosh(g * x + kBias);
    const double was = last.g == g ? last.area : table.logCosh(g * last.x + kBias);
    const double step = x - last.x;
    const double out = std::fabs(step) < 1e-5 ? (table.tanh(g * 0.5 * (x + last.x) + kBias) - t) / slope
                                              : ((now - was) / g - t * step) / (step * slope);
    last = {x, g, now};
    return out;
  }

  // The knobs move towards where they are set with a time constant of about 10 ms, the
  // capacitors likewise in ratio.
  void glide() {
    auto toward = [this](double& now, double to) {
      if (now == to) return;
      now += kGlide * (to - now);
      if (std::fabs(to - now) < 1e-4) now = to;
      stale_ = true;
    };
    auto ratio = [this](double& now, double to) {
      if (now == to) return;
      now *= std::pow(to / now, kGlide);
      if (std::fabs(to / now - 1) < 1e-3) now = to;
      stale_ = true;
    };
    toward(now_.lowBoost, to_.lowBoost);
    toward(now_.lowCut, to_.lowCut);
    toward(now_.highBoost, to_.highBoost);
    toward(now_.width, to_.width);
    toward(now_.highCut, to_.highCut);
    ratio(caps_.boost, capsTo_.boost);
    ratio(caps_.cut, capsTo_.cut);
    ratio(caps_.peak, capsTo_.peak);
    ratio(caps_.peakL, capsTo_.peakL);
    ratio(caps_.high, capsTo_.high);
    valve_ += float(kGlide) * (valveTo_ - valve_);
    if (std::fabs(valveTo_ - valve_) < 1e-4f) valve_ = valveTo_;
  }

  void settle() {
    for (auto& net : net_) net.clear();
    for (auto& o : over_) o.clear();
    dc_[0] = dc_[1] = dcIn_[0] = dcIn_[1] = 0;
    last_[0] = last_[1] = Last();
  }

  Network net_[2];
  Oversampled over_[2];
  DelayLine<8> dry_[2];
  Knobs to_, now_;
  Caps capsTo_, caps_;
  float valveTo_ = 0, valve_ = 0, outputTo_ = 1, output_ = 1, wet_ = 0;
  float dc_[2] = {}, dcIn_[2] = {};
  // The last point put into the curve.
  struct Last { double x = 0, g = 0, area = 0; };
  Last last_[2];
  double rest_ = 0;
  unsigned phase_ = 0;
  bool fresh_ = true, stale_ = true;
};

}  // namespace palmwine
