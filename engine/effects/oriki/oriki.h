#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include "../../core/math.h"
#include "pitch.h"
#include "tune.h"

// Oriki: pitch correction. The pitch is found by YIN and the voice is put back together period by
// period (pitch-synchronous overlap-add: E. Moulines and F. Charpentier, Speech Communication 9,
// 1990), with each period placed as far from the last as the note to be heard needs. The shape of
// each period, which carries the vowel, is kept, or stretched by Throat.
//
// What has no pitch goes through as it is, at the level Breath sets.
namespace oriki {

enum Param { kSpeed, kHuman, kVibrato, kThroat, kBreath, kBlend, kFirstOff, kKey = kFirstOff + 12, kParams };

constexpr int kRing = 1 << 13, kMask = kRing - 1;
// Samples by which what comes out is behind what goes in: enough to have found the pitch and to
// reach into the periods ahead.
constexpr int kLatency = 2560;
constexpr int kFrames = 64;
static_assert(kSpan < kRing && kLatency + 2 * kLongest + kLongest < kRing, "the ring holds what is reached for");
// A hop's pitch is first asked for when a period is placed that far ahead.
static_assert(kSpan / 2 + 7 * 64 < kLatency - kLongest - kHop, "the last turn is still in time");

inline float kept(int k, float v) {
  if (k == kSpeed) return std::min(400.f, std::max(0.f, v));
  if (k == kHuman) return std::min(1.f, std::max(0.f, v));
  if (k == kVibrato) return std::min(2.f, std::max(0.f, v));
  if (k == kThroat) return std::min(12.f, std::max(-12.f, v));
  if (k == kBreath || k == kBlend) return std::min(1.f, std::max(0.f, v));
  if (k == kKey) return std::min(4095.f, std::max(0.f, v));
  return v > 0.5f ? 1.f : 0.f;
}

// What was found at one hop and what is to be done about it.
struct Frame {
  int64_t hop = -1;
  float period = 0, ratio = 1;
  float sung = 0, heard = 0;                       // as notes, 0 where there is none
};

inline Frame judge(int64_t hop, const Found& found, Tune& tune, const Settings& settings) {
  Frame f;
  f.hop = hop;
  if (found.period > 0) {
    f.period = found.period;
    f.sung = noteOf(found.period);
    f.heard = tune.next(f.sung, settings);
    f.ratio = std::min(2.f, std::max(0.5f, std::pow(2.f, (f.heard - f.sung) / 12)));
  } else {
    tune.rest();
  }
  return f;
}

inline Settings settingsOf(const float* p) {
  Settings s;
  s.speed = kept(kSpeed, p[kSpeed]);
  s.human = kept(kHuman, p[kHuman]);
  s.vibrato = kept(kVibrato, p[kVibrato]);
  s.notes = uint32_t(kept(kKey, p[kKey]) + 0.5f);
  for (int n = 0; n < 12; ++n)
    if (p[kFirstOff + n] > 0.5f) s.notes &= ~(1u << n);
  return s;
}

// How many hops `frames` samples have.
inline int hops(int frames) { return (frames + kHop - 1) / kHop; }

// The pitch sung and the pitch heard over a whole phrase, two notes a hop, for drawing it: what
// playing it from its start does.
inline void curve(const float* x, int frames, const float* p, float* out) {
  const Settings settings = settingsOf(p);
  Tune tune;
  float span[kSpan];
  for (int hop = 0; hop < hops(frames); ++hop) {
    const int from = hop * kHop - kSpan / 2;
    for (int i = 0; i < kSpan; ++i) span[i] = from + i >= 0 && from + i < frames ? x[from + i] : 0.f;
    const Frame f = judge(hop, estimate(span), tune, settings);
    out[2 * hop] = f.sung;
    out[2 * hop + 1] = f.heard;
  }
}

class Oriki {
 public:
  // Keeps its turn.
  void clear() {
    const int turn = turn_;
    *this = Oriki();
    turn_ = turn;
  }
  // Units take turns at finding the pitch, so that they do not all do it at once. A turn is how
  // many samples late a unit looks; it changes nothing that is heard.
  static constexpr int kTurns = 8, kTurn = 64;
  void takeTurn(int unit) { turn_ = (unit % kTurns) * kTurn; }

  void set(const float* p) {
    settings_ = settingsOf(p);
    formant_ = std::pow(2.f, kept(kThroat, p[kThroat]) / 12);
    // Breaths and consonants: left alone at 100%, 24 dB down at nothing.
    breath_ = std::pow(10.f, -24 * (1 - kept(kBreath, p[kBreath])) / 20);
    blendTo_ = kept(kBlend, p[kBlend]);
  }

  static constexpr int latency() { return kLatency; }
  // The note last heard and the note sung, for the face. 0 where there is none.
  float sung() const { return sung_; }
  float heard() const { return heard_; }

  void process(float* const* x, int channels, int n, bool on) {
    const float wetTo = on ? 1.f : 0.f;
    if (fresh_) {
      fresh_ = false;
      wet_ = wetTo;
      blend_ = blendTo_;
    }
    const float wetFrom = wet_, blendFrom = blend_;
    wet_ = wetTo;
    blend_ += 0.25f * (blendTo_ - blend_);
    for (int i = 0; i < n; ++i) {
      const float share = float(i + 1) / float(n);
      const float wet = (wetFrom + (wet_ - wetFrom) * share) * (blendFrom + (blend_ - blendFrom) * share);
      float sum = 0;
      for (int c = 0; c < channels; ++c) {
        in_[c][now_ & kMask] = x[c][i];
        sum += x[c][i];
      }
      mono_[now_ & kMask] = sum / float(channels);
      // The pitch at a hop is found once the sound half a span past it is in, and in this unit's turn.
      const int64_t past = now_ + 1 - kSpan / 2 - turn_;
      if (past >= 0 && past % kHop == 0) listen(past / kHop);
      const int64_t out = now_ - kLatency;
      if (out >= 0) {
        while (next_ <= double(out + kLongest)) place(channels);
        const Frame& f = frame(double(out));
        const bool voiced = f.period > 0;
        const bool active = voiced && (std::fabs(f.ratio - 1) > 1e-4f || formant_ != 1);
        step(mix_, active ? 1.f : 0.f, 1.f / 480);
        step(air_, voiced ? 1.f : breath_, 1.f / 480);
      }
      const int slot = int(std::max<int64_t>(out, 0)) & kMask;
      for (int c = 0; c < channels; ++c) {
        float y = 0, dry = 0;
        if (out >= 0) {
          dry = in_[c][slot];
          y = dry * air_;
          if (mix_ > 0 && weight_[slot] > 0.05f) y += mix_ * (out_[c][slot] / weight_[slot] - y);
        }
        x[c][i] = dry + wet * (y - dry);
      }
      if (out >= 0) {
        for (int c = 0; c < 2; ++c) out_[c][slot] = 0;
        weight_[slot] = 0;
      }
      ++now_;
    }
  }

 private:
  static void step(float& v, float to, float by) { v += std::min(by, std::max(-by, to - v)); }

  const Frame& frame(double time) const {
    const int64_t hop = int64_t(time / kHop + 0.5);
    const Frame& f = frames_[hop % kFrames];
    static const Frame none;
    return f.hop == hop ? f : none;
  }

  void listen(int64_t hop) {
    // Before the sound starts the ring holds nothing, which is what a span reaching there reads.
    const int64_t from = hop * kHop - kSpan / 2;
    for (int i = 0; i < kSpan; ++i) span_[i] = mono_[(from + i) & kMask];
    const Frame f = judge(hop, estimate(span_), tune_, settings_);
    frames_[hop % kFrames] = f;
    sung_ = f.sung;
    heard_ = f.heard;
  }

  float at(const float* ring, double time) const {
    const int64_t n = int64_t(std::floor(time));
    const float f = float(time - double(n));
    const float a = ring[n & kMask], b = ring[(n + 1) & kMask];
    return a + f * (b - a);
  }

  // Places one period of the output.
  void place(int channels) {
    const Frame& f = frame(next_);
    if (f.period <= 0) {
      tracking_ = false;
      next_ += kHop;
      return;
    }
    const float period = f.period;
    const int half = int(period);
    if (!tracking_ || std::fabs(mark_ - next_) > 2.0 * period) {
      // The first period of a run is centred on its strongest crest.
      const int64_t about = int64_t(next_);
      mark_ = double(about);
      float top = -1e30f;
      for (int64_t t = about - half / 2; t <= about + half / 2; ++t)
        if (mono_[t & kMask] > top) { top = mono_[t & kMask]; mark_ = double(t); }
      tracking_ = true;
    } else {
      // Then each is the stretch a period on that is most like the one before.
      while (mark_ + 0.5 * period < next_) mark_ = follow(mark_, period);
      while (mark_ - 0.5 * period > next_) mark_ -= period;
    }
    const double centre = next_;
    const int64_t from = int64_t(std::ceil(centre - half)), to = int64_t(std::floor(centre + half));
    for (int64_t m = std::max(from, now_ - kLatency); m <= to; ++m) {
      const float t = float(double(m) - centre);
      const float w = 0.5f + 0.5f * std::cos(kPi * t / float(half));
      const double source = mark_ + double(t) * formant_;
      const int slot = int(m & kMask);
      for (int c = 0; c < channels; ++c) out_[c][slot] += w * at(in_[c], source);
      weight_[slot] += w;
    }
    next_ += double(period) / f.ratio;
  }

  // The lag at which the stretch about `mark` is found again a period on, between samples, so that
  // the marks keep to one point of each period.
  double follow(double mark, float period) const {
    const int64_t here = int64_t(mark + 0.5);
    const int reach = std::max(2, int(period / 8)), half = std::max(8, int(period / 2));
    const int usual = int(period + 0.5f), stride = half > 128 ? 2 : 1;
    float before = 0, best = -1e30f, a = 0, b = 0, c = 0;
    int found = usual;
    for (int lag = usual - reach - 1; lag <= usual + reach + 1; ++lag) {
      float same = 0, power = 1e-12f;
      for (int i = -half; i <= half; i += stride) {
        const float v = mono_[(here + lag + i) & kMask];
        same += mono_[(here + i) & kMask] * v;
        power += v * v;
      }
      same /= std::sqrt(power);
      if (lag == found + 1) c = same;
      if (lag >= usual - reach && lag <= usual + reach && same > best) {
        best = same;
        found = lag;
        a = before;
        b = same;
        c = same;
      }
      before = same;
    }
    const float bend = a - 2 * b + c;
    const float shift = bend < 0 ? std::min(0.5f, std::max(-0.5f, 0.5f * (a - c) / bend)) : 0.f;
    return mark + found + shift;
  }

  Settings settings_;
  Tune tune_;
  float in_[2][kRing] = {}, mono_[kRing] = {}, out_[2][kRing] = {}, weight_[kRing] = {}, span_[kSpan] = {};
  Frame frames_[kFrames];
  int64_t now_ = 0;
  double next_ = 0, mark_ = 0;
  int turn_ = 0;
  float formant_ = 1, breath_ = 1, blend_ = 1, blendTo_ = 1, wet_ = 1, mix_ = 0, air_ = 1, sung_ = 0, heard_ = 0;
  bool tracking_ = false, fresh_ = true;
};

}  // namespace oriki
