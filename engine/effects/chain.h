#pragma once
#include <memory>
#include "../core/delay.h"
#include "compressor/compressor.h"
#include "contour/contour.h"
#include "danfo/danfo.h"
#include "lagoon/lagoon.h"
#include "palmwine/palmwine.h"
#include "cut/cut.h"
#include "deesser/deesser.h"
#include "gate/gate.h"
#include "eq/eq.h"
#include "festac/festac.h"
#include "gangan/gangan.h"
#include "goslow/goslow.h"
#include "oriki/oriki.h"
#include "saturator/oversample.h"
#include "saturator/saturator.h"
#include "suya/suya.h"

// The effects a sound can have, at most one of each. Delay, reverb and Harmattan are sends taken
// after the inserts, Third Mainland hears a group together, and Give Way, Owambe and Keke act
// where the sound is placed. The rest are inserts and run in the order they are listed.
enum class Fx { Eq, Cut, Compressor, Saturator, Delay, Reverb, Contour, Danfo, Lagoon, Harmattan, GiveWay, Mainland, Suya, Palmwine, Gangan, Owambe, Keke, Festac, GoSlow, Oriki, Gate, DeEsser, BedEq };
constexpr int kFxTypes = 23;
// Contour, with sixteen bands, has the most numbers.
constexpr int kFxParams = contour::kParams;
inline bool isSend(int type) {
  return type == int(Fx::Delay) || type == int(Fx::Reverb) || type == int(Fx::Harmattan);
}
// Samples a change of setting is spread over: one block. Priming runs fewer, and so only
// starts the change.
constexpr int kRampSamples = 128;

struct FxSlot {
  int type = 0;
  bool on = true;
  float p[kFxParams] = {};
};

// Numbers worked out once and read by every chain.
struct ChainTables {
  Oversampled::Filters filters;
  Saturator::Table curve;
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
    fresh_ = true;
  }

  const FxSlot* find(Fx type) const {
    for (int i = 0; i < count_; ++i)
      if (slot_[i].type == int(type)) return &slot_[i];
    return nullptr;
  }

  // Samples by which the inserts make the sound late. It is the same whether they are on or off,
  // so that switching does not move the sound.
  int latency(int factor) const {
    int late = 0;
    for (int i = 0; i < count_; ++i) late += latencyOf(Fx(slot_[i].type), factor);
    return late;
  }

  // Go Slow keeps seconds of the sound, so it is lent the room for that by whoever owns the chain.
  void lend(goslow::Memory* memory) { slow_.attach(memory); }
  // Oriki keeps a good deal of the sound too, and is lent the same way. Set it before its settings.
  void lend(oriki::Oriki* unit) { tune_ = unit; }
  // Radians Go Slow turns the sound by at this moment.
  float wander() const {
    const FxSlot* slot = find(Fx::GoSlow);
    return slot && slow_.memory() ? slow_.wander() : 0.f;
  }

  const contour::Contour& contour() const { return contour_; }

  // What a face's meter reads: the most Danfo or Lagoon has turned the sound down, in dB,
  // since last asked, for Lagoon how lit its cell has been and its slow release in seconds, and
  // for Festac the level going out of each channel in VU.
  void readMeter(Fx type, float* out) {
    out[0] = out[1] = out[2] = 0;
    if (type == Fx::Danfo) out[0] = danfo_.takeReduction();
    if (type == Fx::Lagoon) {
      out[0] = lagoon_.takeReduction();
      out[1] = lagoon_.memory();
      out[2] = lagoon_.releaseSeconds();
    }
    if (type == Fx::Gangan) out[0] = gangan_.gain();
    if (type == Fx::Festac)
      for (int c = 0; c < 2; ++c) out[c] = festac_.level(c);
    if (type == Fx::Oriki && tune_) {
      out[0] = tune_->sung();
      out[1] = tune_->heard();
    }
    if (type == Fx::GoSlow) {
      out[0] = float(slow_.step());
      out[1] = slow_.offset();
    }
  }

  // Plays only what a band of Contour hears, while it is held. -1 for none.
  void listen(int band) { contour_.listen(band); }

  // Runs the inserts over `n` samples of one or two channels, at most kRampSamples. `factor` is
  // the rate the saturator runs at, 2 or 4 times. `tap`, if given, is shown what goes in and
  // out of Contour. `time` is the song time, in samples, of the first sample that goes in.
  void process(float* const* x, int channels, int n, int factor, const ChainTables& tables,
               contour::Tap* tap = nullptr, double time = 0) {
    int behind = 0;                      // by which the inserts so far have made the sound late
    for (int i = 0; i < count_; ++i) {
      const FxSlot& s = slot_[i];
      if (isSend(s.type)) continue;
      const int before = behind;
      behind += latencyOf(Fx(s.type), factor);
      float& wet = wet_[s.type];
      const float to = s.on ? 1.f : 0.f;
      // After a reset an effect starts as set. Later, switching fades over one block.
      const float from = fresh_ ? to : wet;
      wet = from + (to - from) * float(n) / float(kRampSamples);
      auto blend = [&](int k) { return from + (to - from) * float(k + 1) / float(kRampSamples); };
      const bool idle = from == 0 && to == 0;
      switch (Fx(s.type)) {
        case Fx::Eq:
          if (idle) break;
          for (int c = 0; c < channels; ++c)
            for (int k = 0; k < n; ++k) x[c][k] += blend(k) * (eq_[c].tick(x[c][k]) - x[c][k]);
          break;
        case Fx::BedEq:
          // The same EQ on every sound of the bed, which for a filter is EQ on their sum.
          if (idle) break;
          for (int c = 0; c < channels; ++c)
            for (int k = 0; k < n; ++k) x[c][k] += blend(k) * (bed_[c].tick(x[c][k]) - x[c][k]);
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
          saturate(x, channels, n, s, factor, tables);
          break;
        case Fx::Contour:
          if (tap) tap->write(tap->pre, x, channels, n);
          if (!idle) fade(x, channels, n, from, to, [&] { contour_.process(x, channels, n); });
          if (tap) {
            tap->write(tap->post, x, channels, n);
            tap->advance(n);
          }
          break;
        case Fx::Danfo:
          if (!idle) fade(x, channels, n, from, to, [&] { danfo_.process(x, channels, n, tables.filters); });
          break;
        case Fx::Lagoon:
          if (!idle) fade(x, channels, n, from, to, [&] { lagoon_.process(x, channels, n, tables.filters); });
          break;
        case Fx::Suya:
          // It fades in and out itself, as late when off as when on.
          suya_.process(x, channels, n, factor, tables.filters, tables.curve, s.on);
          break;
        case Fx::Palmwine:
          palmwine_.process(x, channels, n, tables.filters, tables.curve, s.on);
          break;
        case Fx::Gangan:
          gangan_.process(x, channels, n, factor, tables.filters, s.on);
          break;
        case Fx::Gate:
          if (!idle) fade(x, channels, n, from, to, [&] { gate_.process(x, channels, n); });
          break;
        case Fx::DeEsser:
          if (!idle) fade(x, channels, n, from, to, [&] { deesser_.process(x, channels, n); });
          break;
        case Fx::Festac:
          festac_.process(x, channels, n, tables.filters, s.on);
          break;
        case Fx::Oriki:
          if (tune_) tune_->process(x, channels, n, s.on);
          break;
        case Fx::GoSlow:
          // What comes out of it now is the song as long ago as it and those before it take.
          slow_.process(x, channels, n, time - before - slow_.latency(), s.on);
          break;
        default: break;
      }
    }
    fresh_ = false;
  }

 private:
  int latencyOf(Fx type, int factor) const {
    switch (type) {
      case Fx::Saturator: case Fx::Suya: case Fx::Gangan: return Oversampled::latency(factor);
      // Palmwine always runs at four times the rate, as its circuit needs.
      case Fx::Palmwine: return Oversampled::latency(palmwine::kFactor);
      // A tape machine plays back some milliseconds after it records.
      case Fx::Festac: return festac::latency();
      case Fx::GoSlow: return slow_.memory() ? slow_.latency() : 0;
      case Fx::Oriki: return tune_ ? oriki::kLatency : 0;
      default: return 0;
    }
  }

  // Runs an insert, fading over the block while it is being switched on or off.
  template <class Process>
  static void fade(float* const* x, int channels, int n, float from, float to, Process process) {
    const bool fading = from != 1 || to != 1;
    float dry[2][kRampSamples];
    if (fading)
      for (int c = 0; c < channels; ++c) std::copy(x[c], x[c] + n, dry[c]);
    process();
    if (fading)
      for (int c = 0; c < channels; ++c)
        for (int k = 0; k < n; ++k) {
          const float wet = from + (to - from) * float(k + 1) / float(kRampSamples);
          x[c][k] = dry[c][k] + wet * (x[c][k] - dry[c][k]);
        }
  }

  void saturate(float* const* x, int channels, int n, const FxSlot& s, int factor, const ChainTables& tables) {
    const float mix = s.on ? limit(s.p[1], 0, 1) : 0.f;
    if (fresh_) { mix_ = mix; fade_ = mix > 0; driveNow_ = drive_; outNow_ = satOut_; }
    // Switched off or all dry, the sound is only delayed, bit for bit. Coming in or out of
    // that it fades over the block.
    const bool idle = fade_ == 0 && mix == 0;
    const float to = mix > 0 ? 1.f : 0.f;   // whether the processed sound is heard at all
    const int late = Oversampled::latency(factor);
    for (int c = 0; c < channels; ++c) {
      for (int k = 0; k < n; ++k) {
        dry_[c].push(x[c][k]);
        const float dry = dry_[c].read(late);
        if (idle) {
          x[c][k] = dry;
          continue;
        }
        const float t = float(k + 1) / float(kRampSamples);
        const float wet = mix_ + (mix - mix_) * t;
        const float drive = driveNow_ + (drive_ - driveNow_) * t, out = outNow_ + (satOut_ - outNow_) * t;
        const float y = over_[c].tick(tables.filters, factor, x[c][k], [&](float v) {
          // The curve averages over the last step, so the dry part it is mixed with does too:
          // the two then stay in phase right up to the top of the band.
          const float dryNow = v + wet * 0.5f * (last_[c] - v);
          last_[c] = v;
          return dryNow + wet * (sat_[c].tick(tables.curve, v, drive) * out - dryNow);
        });
        x[c][k] = dry + (fade_ + (to - fade_) * t) * (y - dry);
      }
      if (mix == 0 && n == kRampSamples) {
        sat_[c] = Saturator();
        over_[c].clear();
        last_[c] = 0;
      }
    }
    const float done = float(n) / float(kRampSamples);
    mix_ += (mix - mix_) * done;
    fade_ += (to - fade_) * done;
    driveNow_ += (drive_ - driveNow_) * done;
    outNow_ += (satOut_ - outNow_) * done;
  }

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
      case Fx::BedEq:
        for (auto& e : bed_)
          e.set(48000, 120, limit(p[0], -18, 18), limit(p[2], 100, 10000), 0.7f, limit(p[1], -18, 18), 3000, 2, 0, 8000,
                limit(p[3], -18, 18));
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
      case Fx::Contour: contour_.set(p); break;
      case Fx::Danfo: danfo_.set(p); break;
      case Fx::Lagoon: lagoon_.set(p); break;
      case Fx::Suya: suya_.set(p); break;
      case Fx::Palmwine: palmwine_.set(p); break;
      case Fx::Gangan: gangan_.set(p); break;
      case Fx::Festac: festac_.set(p); break;
      case Fx::Gate: gate_.set(p); break;
      case Fx::DeEsser: deesser_.set(p); break;
      case Fx::GoSlow: slow_.set(p); break;
      case Fx::Oriki: if (tune_) tune_->set(p); break;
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
      case Fx::BedEq: for (auto& e : bed_) e.clear(); break;
      case Fx::Cut: for (int c = 0; c < 2; ++c) { lowCut_[c].clear(); highCut_[c].clear(); } break;
      case Fx::Compressor: comp_.fast = comp_.slow = comp_.lastOut = 0; break;
      case Fx::Contour: contour_.clear(); break;
      case Fx::Danfo: danfo_.clear(); break;
      case Fx::Lagoon: lagoon_.clear(); break;
      case Fx::Suya: suya_.clear(); break;
      case Fx::Palmwine: palmwine_.clear(); break;
      case Fx::Gangan: gangan_.clear(); break;
      case Fx::Festac: festac_.clear(); break;
      case Fx::Gate: gate_.clear(); break;
      case Fx::DeEsser: deesser_.clear(); break;
      case Fx::GoSlow: slow_.clear(); break;
      case Fx::Oriki: if (tune_) tune_->clear(); break;
      case Fx::Saturator:
        for (int c = 0; c < 2; ++c) { sat_[c] = Saturator(); over_[c].clear(); dry_[c].clear(); last_[c] = 0; }
        mix_ = fade_ = 0;
        break;
      default: break;
    }
  }

  FxSlot slot_[kFxTypes];
  int count_ = 0;
  bool present_[kFxTypes] = {};
  bool fresh_ = true;
  float wet_[kFxTypes] = {};
  Eq eq_[2], bed_[2];
  Cut lowCut_[2], highCut_[2];
  bool lowCutOn_ = false, highCutOn_ = false;
  Compressor comp_;
  contour::Contour contour_;
  danfo::Danfo danfo_;
  lagoon::Lagoon lagoon_;
  suya::Suya suya_;
  palmwine::Palmwine palmwine_;
  gangan::Gangan gangan_;
  festac::Tape festac_;
  Gate gate_;
  DeEsser deesser_;
  goslow::Slow slow_;
  oriki::Oriki* tune_ = nullptr;
  float makeup_ = 1;
  Saturator sat_[2];
  Oversampled over_[2];
  DelayLine<8> dry_[2];
  float last_[2] = {};
  float drive_ = 1, satOut_ = 1;
  float driveNow_ = 1, outNow_ = 1, mix_ = 0, fade_ = 0;   // where the last block ended
};
