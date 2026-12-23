#pragma once
#include <algorithm>
#include <cmath>
#include "../../core/math.h"
#include "../saturator/added.h"

// A leveller in the manner of optical ones: a detector lights a cell, the cell lets go quickly
// at first and then slowly, more slowly the longer and harder it has been lit, and a valve
// stage follows. The starting numbers were measured; see notes.md.
namespace lagoon {

// Squeeze 0 to 100, gain dB, mode (0 level, 1 limit), speech (0 or 1), mix, valve.
enum Param { kSqueeze, kGain, kMode, kSpeech, kMix, kValve, kParams };

/** What the light cell does at one setting of its controls. */
struct Cell {
  float threshold;   // dBFS, RMS
  float ratio, knee;
  float attackMs, fastMs;
  float slowMs;      // stretched by how long the cell has been lit
  float share;       // of the reduction that the slow part holds
  float memoryS;     // how quickly being lit is forgotten
};

// A number read off the knob's travel, straight between the settings it is known at.
template <int N>
inline float along(float squeeze, const float (&knob)[N], const float (&value)[N]) {
  int i = 1;
  while (i < N - 1 && squeeze > knob[i]) ++i;
  const float t = std::min(1.f, std::max(0.f, (squeeze - knob[i - 1]) / (knob[i] - knob[i - 1])));
  return value[i - 1] + t * (value[i] - value[i - 1]);
}

inline Cell cellAt(float squeeze, bool limit) {
  // The threshold was found from the recordings at 50, 65, 80 and 100. Below that it rises out
  // of reach, so that with no squeeze nothing is turned down.
  static constexpr float kKnob[7] = {0, 20, 35, 50, 65, 80, 100};
  static constexpr float kThreshold[7] = {10, -3, -11, -18.4f, -21.4f, -27.9f, -38.9f};
  const float threshold = along(squeeze, kKnob, kThreshold);
  if (!limit) return {threshold, 4.8f, 8.6f, 7.5f, 63, 3000, 0.14f, 9.5f};
  // Limiting lets go faster the harder the knob is turned.
  static constexpr float kAt[4] = {50, 65, 80, 100};
  static constexpr float kAttack[4] = {8.9f, 5, 4.6f, 3.7f};
  static constexpr float kFast[4] = {50, 40, 20, 16};
  static constexpr float kSlow[4] = {3000, 2300, 1400, 1000};
  static constexpr float kShare[4] = {0.3f, 0.25f, 0.23f, 0.12f};
  static constexpr float kKnee[4] = {7, 9, 13, 13};
  return {threshold, 5, along(squeeze, kAt, kKnee), along(squeeze, kAt, kAttack), along(squeeze, kAt, kFast), along(squeeze, kAt, kSlow),
          along(squeeze, kAt, kShare), 6};
}

class Lagoon {
 public:
  void set(const float* p) {
    auto limit = [](float v, float low, float high) { return std::isfinite(v) ? std::min(high, std::max(low, v)) : low; };
    const float squeeze = limit(p[kSqueeze], 0, 100);
    cellTo_ = cellAt(squeeze, p[kMode] >= 0.5f);
    gain_.to = dbToGain(limit(p[kGain], 0, 40));
    speech_.to = limit(p[kSpeech], 0, 1);
    mix_.to = limit(p[kMix], 0, 1);
    valve_.to = limit(p[kValve], 0, 1);
  }

  void clear() {
    for (Side& s : side_) s = Side();
    power_ = fast_ = slow_ = lit_ = reduction_ = meter_ = 0;
    now_ = then_ = 1;
    phase_ = 0;
    fresh_ = true;
  }

  // The most reduction in dB since this was last asked.
  float takeReduction() {
    const float most = meter_;
    meter_ = reduction_;
    return most;
  }
  // How lit the cell has lately been, in dB of reduction, and the time constant in seconds with
  // which its slow part would let go now.
  float memory() const { return lit_; }
  float releaseSeconds() const { return 0.001f * cellNow_.slowMs * (0.25f + lit_ / 10); }

  // Runs over one or two channels in place, turning both down alike.
  void process(float* const* x, int channels, int n, const Oversampled::Filters& filters) {
    if (fresh_) {
      cellNow_ = cellTo_;
      for (Glide* g : {&gain_, &speech_, &mix_, &valve_}) g->now = g->to;
      fresh_ = false;
    }
    for (int i = 0; i < n; ++i) {
      const float gain = gain_.step(), speech = speech_.step(), mix = mix_.step(), valve = valve_.step();
      float heard = 0;
      for (int c = 0; c < channels; ++c) {
        Side& s = side_[c];
        // For speech the detector hears the highs 8 dB louder.
        s.low += kShelfPole * (x[c][i] - s.low);
        const float ear = x[c][i] + speech * 1.51f * (x[c][i] - s.low);
        heard += ear * ear;
      }
      power_ += kPowerPole * (heard / float(channels) - power_);
      // The cell is moved on every few samples, and its gain glides there.
      if (phase_ == 0) tick();
      const float turned = now_ + (then_ - now_) * float(phase_ + 1) / float(kTick);
      phase_ = (phase_ + 1) % kTick;
      for (int c = 0; c < channels; ++c) {
        const float quiet = x[c][i] * turned * gain;
        const bool bending = valve > 0 && std::abs(quiet) > 1e-9f;
        const float added = side_[c].valve.tick(filters, bending, quiet, [&](float v) { return valve * (bend(v) - v); });
        x[c][i] += mix * (quiet + added - x[c][i]);
      }
    }
    for (Side& s : side_)
      if (!(std::abs(s.low) > 1e-18f)) s.low = 0;
    if (!(power_ > 1e-18f)) power_ = 0;
  }

 private:
  static constexpr int kTick = 16;
  static constexpr float kPowerPole = 0.0165f;   // a mean over about 2.5 ms
  static constexpr float kShelfPole = 0.230f;    // about 2 kHz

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
    float low = 0;
    Added valve;
  };

  // A valve's curve: it eases one way sooner than the other, and has unit gain for small signals.
  static float bend(float v) {
    constexpr float kDrive = 1.2f, kBias = 0.2f;
    const float rest = std::tanh(kBias);
    return (std::tanh(kDrive * v + kBias) - rest) / (kDrive * (1 - rest * rest));
  }

  void tick() {
    // The cell's own numbers glide too, so that moving a control makes no step.
    Cell& c = cellNow_;
    auto toward = [](float& v, float to) { v += 0.02f * (to - v); };
    toward(c.threshold, cellTo_.threshold);
    toward(c.ratio, cellTo_.ratio);
    toward(c.knee, cellTo_.knee);
    toward(c.attackMs, cellTo_.attackMs);
    toward(c.fastMs, cellTo_.fastMs);
    toward(c.slowMs, cellTo_.slowMs);
    toward(c.share, cellTo_.share);
    toward(c.memoryS, cellTo_.memoryS);

    constexpr float kMs = 1000.f * kTick / 48000;
    auto step = [](float ms) { return 1 - std::exp(-kMs / ms); };
    const float level = power_ > 1e-12f ? 10 * std::log10(power_) : -120.f;
    const float over = level - c.threshold, half = c.knee / 2;
    const float past = over < -half ? 0 : over > half ? over : (over + half) * (over + half) / (2 * c.knee);
    const float want = past * (1 - 1 / c.ratio);

    const float attack = step(c.attackMs);
    fast_ += (want > fast_ ? attack : step(c.fastMs)) * (want - fast_);
    lit_ += step(1000 * c.memoryS) * (want - lit_);
    slow_ += (want > slow_ ? 0.3f * attack : step(c.slowMs * (0.25f + lit_ / 10))) * (want - slow_);
    if (want == 0) {
      if (fast_ < 1e-5f) fast_ = 0;
      if (slow_ < 1e-5f) slow_ = 0;
      if (lit_ < 1e-5f) lit_ = 0;
    }
    reduction_ = (1 - c.share) * fast_ + c.share * slow_;
    meter_ = std::max(meter_, reduction_);
    now_ = then_;
    then_ = reduction_ > 0 ? dbToGain(-reduction_) : 1.f;
  }

  Glide gain_, speech_, mix_, valve_;
  Cell cellTo_ = cellAt(0, false), cellNow_ = cellTo_;
  float power_ = 0, fast_ = 0, slow_ = 0, lit_ = 0, reduction_ = 0, meter_ = 0;
  float now_ = 1, then_ = 1;
  int phase_ = 0;
  Side side_[2];
  bool fresh_ = true;
};

}  // namespace lagoon
