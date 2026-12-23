#pragma once
#include <memory>
#include "../core/delay.h"
#include "compressor/compressor.h"
#include "cut/cut.h"
#include "eq/eq.h"
#include "saturator/oversample.h"
#include "saturator/saturator.h"

// The effects a sound can have, at most one of each. The first four are inserts and run in the
// order they are listed; delay and reverb are sends taken after them.
enum class Fx { Eq, Cut, Compressor, Saturator, Delay, Reverb };
constexpr int kFxTypes = 6;
constexpr int kInserts = 4;
constexpr int kFxParams = 10;

struct FxSlot {
  int type = 0;
  bool on = true;
  float p[kFxParams] = {};
};

// One sound's effects: its settings and all the state they need. No memory is taken later.
class Chain {
 public:
  // Unknown types and second slots of a type are dropped, and every number is kept in range.
  void set(const FxSlot* slots, int count) {
    bool present[kFxTypes] = {};
    count_ = 0;
    for (int i = 0; i < count; ++i) {
      FxSlot s = slots[i];
      if (s.type < 0 || s.type >= kFxTypes || present[s.type]) continue;
      present[s.type] = true;
      for (float& v : s.p) if (!std::isfinite(v)) v = 0;
      slot_[count_++] = s;
      apply(s);
    }
    for (int t = 0; t < kFxTypes; ++t) {
      if (present_[t] && !present[t]) clearType(Fx(t));
      present_[t] = present[t];
    }
  }

  void clear() {
    for (int t = 0; t < kFxTypes; ++t) clearType(Fx(t));
    for (auto& d : align_) d.clear();
    fresh_ = true;
  }

  const FxSlot* find(Fx type) const {
    for (int i = 0; i < count_; ++i)
      if (slot_[i].type == int(type)) return &slot_[i];
    return nullptr;
  }

  bool saturates() const { return present_[int(Fx::Saturator)]; }

  // Runs the inserts over a block of one or two channels. `align` delays a sound without a
  // saturator by as much as one with it, so that all sounds stay in step.
  void process(float* const* x, int channels, int n, bool align, int factor, const Oversampled::Filters& filters) {
    for (int i = 0; i < count_; ++i) {
      const FxSlot& s = slot_[i];
      if (s.type >= kInserts) continue;
      float& wet = wet_[s.type];
      const float to = s.on ? 1.f : 0.f;
      // After a reset an effect starts as set. Later, switching fades over one block.
      const float from = fresh_ ? to : wet;
      wet = to;
      auto blend = [&](int k) { return from + (to - from) * float(k + 1) / float(n); };
      const bool idle = from == 0 && to == 0;
      switch (Fx(s.type)) {
        case Fx::Eq:
          if (idle) break;
          for (int c = 0; c < channels; ++c)
            for (int k = 0; k < n; ++k) x[c][k] += blend(k) * (eq_[c].tick(x[c][k]) - x[c][k]);
          break;
        case Fx::Cut:
          if (idle) break;
          for (int c = 0; c < channels; ++c)
            for (int k = 0; k < n; ++k) {
              float y = x[c][k];
              if (lowCutOn_) y = lowCut_[c].tick(y);
              if (highCutOn_) y = highCut_[c].tick(y);
              x[c][k] += blend(k) * (y - x[c][k]);
            }
          break;
        case Fx::Compressor:
          if (idle) break;
          for (int k = 0; k < n; ++k) {
            float l = x[0][k], r = channels == 2 ? x[1][k] : x[0][k];
            comp_.tick(l, r);
            const float amount = blend(k) * s.p[3];
            x[0][k] += amount * (l * makeup_ - x[0][k]);
            if (channels == 2) x[1][k] += amount * (r * makeup_ - x[1][k]);
          }
          break;
        case Fx::Saturator:
          // Runs even when off, because the dry signal has to be delayed to match.
          for (int c = 0; c < channels; ++c)
            for (int k = 0; k < n; ++k) {
              dry_[c].push(x[c][k]);
              const float dry = dry_[c].read(Oversampled::kLatency);
              const float wetNow = blend(k) * s.p[1];
              const float y = over_[c].tick(filters, factor, x[c][k], [&](float v) { return sat_[c].tick(v, drive_); });
              x[c][k] = dry + wetNow * (y * satOut_ - dry);
            }
          break;
        default: break;
      }
    }
    fresh_ = false;
    // The line is kept filled even when unused, so that when a saturator appears elsewhere
    // this sound steps back in time without a gap.
    if (!saturates())
      for (int c = 0; c < channels; ++c)
        for (int k = 0; k < n; ++k) {
          align_[c].push(x[c][k]);
          if (align) x[c][k] = align_[c].read(Oversampled::kLatency);
        }
  }

 private:
  static float limit(float v, float low, float high) { return std::min(high, std::max(low, v)); }

  void apply(const FxSlot& s) {
    const float* p = s.p;
    switch (Fx(s.type)) {
      case Fx::Eq:
        for (auto& e : eq_)
          e.set(48000, limit(p[4], 20, 1000), limit(p[0], -18, 18), limit(p[2], 20, 20000), limit(p[5], 0.1f, 12),
                limit(p[1], -18, 18), limit(p[8], 20, 20000), limit(p[9], 0.1f, 12), limit(p[7], -18, 18),
                limit(p[6], 1000, 20000), limit(p[3], -18, 18));
        break;
      case Fx::Cut: {
        const int slope = int(limit(p[2], 12, 48));
        lowCutOn_ = p[0] > 20;
        highCutOn_ = p[1] > 0 && p[1] < 20000;
        for (auto& c : lowCut_) c.set(48000, limit(p[0], 20, 2000), slope, true);
        for (auto& c : highCut_) c.set(48000, limit(p[1], 200, 20000), slope, false);
        break;
      }
      case Fx::Compressor: {
        comp_.type = Compressor::Type(int(limit(p[4], 0, 2)));
        comp_.T = limit(p[0], -60, 0);
        comp_.R = limit(p[1], 1, 20);
        comp_.knee = limit(p[6], 0, 24);
        const float speed = limit(p[2], 0, 1);
        // Slow to fast: attack 30 to 0.5 ms and release 400 to 40 ms. The FET type is ten
        // times quicker to act.
        comp_.attMs = 30 * std::pow(1.f / 60, speed) * (comp_.type == Compressor::Fet ? 0.1f : 1.f);
        comp_.relMs = 400 * std::pow(0.1f, speed);
        makeup_ = dbToGain(limit(p[5], 0, 24));
        break;
      }
      case Fx::Saturator:
        drive_ = dbToGain(limit(p[0], 0, 36));
        satOut_ = dbToGain(limit(p[2], -24, 12)) / std::sqrt(drive_);
        break;
      default: break;
    }
  }

  void clearType(Fx type) {
    wet_[int(type) % kFxTypes] = 0;
    switch (type) {
      case Fx::Eq: for (auto& e : eq_) e.clear(); break;
      case Fx::Cut: for (int c = 0; c < 2; ++c) { lowCut_[c].clear(); highCut_[c].clear(); } break;
      case Fx::Compressor: comp_.fast = comp_.slow = comp_.lastOut = 0; break;
      case Fx::Saturator:
        for (int c = 0; c < 2; ++c) { sat_[c] = Saturator(); over_[c].clear(); dry_[c].clear(); }
        break;
      default: break;
    }
  }

  FxSlot slot_[kFxTypes];
  int count_ = 0;
  bool present_[kFxTypes] = {};
  bool fresh_ = true;
  float wet_[kFxTypes] = {};
  Eq eq_[2];
  Cut lowCut_[2], highCut_[2];
  bool lowCutOn_ = false, highCutOn_ = false;
  Compressor comp_;
  float makeup_ = 1;
  Saturator sat_[2];
  Oversampled over_[2];
  DelayLine<64> dry_[2], align_[2];
  float drive_ = 1, satOut_ = 1;
};
