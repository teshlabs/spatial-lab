#pragma once
#include <cstdint>
#include <cstring>
#include "../../core/math.h"
#include "design.h"

// TL-04 Contour: sixteen bands of EQ, any of which can move its gain with the level it hears.
// See notes.md beside this file.
namespace contour {

constexpr int kBands = 16;
constexpr int kSections = 4;   // a 48 dB per octave cut
// Each band is this many numbers, in the order of the fields of Band::Settings.
constexpr int kBandParams = 11;
constexpr int kParams = kBands * kBandParams;
// A dynamic band's filter is designed at gains this far apart and blended between them.
constexpr float kGainStep = 3;
constexpr int kTable = 17;     // 48 dB of travel, gain -24 to +24
// Samples between changes of a moving gain.
constexpr int kUpdate = 8;

enum class Type { Bell, LowShelf, HighShelf, LowCut, HighCut, Tilt };
enum class Channels { Both, Left, Right, Mid, Sides };

// One section in the trapezoidal state-variable form (A. Simper, Cytomic, 2013), which stays
// stable while its coefficients move. A first order section uses g, m0 and m2.
struct Svf {
  float a1 = 1, a2 = 0, a3 = 0, m0 = 1, m1 = 0, m2 = 0;

  static Svf from(const Biquad& q, bool second) {
    Svf s;
    const double atDc = 1 + q.a1 + q.a2, atNyquist = 1 - q.a1 + q.a2;
    const double low = (q.b0 + q.b1 + q.b2) / atDc, high = (q.b0 - q.b1 + q.b2) / atNyquist;
    s.m0 = float(high);
    s.m2 = float(low - high);
    if (second) {
      const double g = std::sqrt(atDc / atNyquist), k = 2 * g * (1 - q.a2) / atDc;
      const double a1 = 1 / (1 + g * (g + k));
      s.a1 = float(a1);
      s.a2 = float(g * a1);
      s.a3 = float(g * g * a1);
      s.m1 = float(2 * g * (q.b0 - q.b2) / atDc - high * k);
    } else {
      const double g = atDc / (1 - q.a1);
      s.a1 = float(g / (1 + g));
      s.a2 = s.a3 = s.m1 = 0;
    }
    return s;
  }

  Svf towards(const Svf& to, float t) const {
    auto mix = [t](float a, float b) { return a + (b - a) * t; };
    return {mix(a1, to.a1), mix(a2, to.a2), mix(a3, to.a3), mix(m0, to.m0), mix(m1, to.m1), mix(m2, to.m2)};
  }
  // Lets the signal through untouched, keeping the filter's state moving.
  Svf idle() const { return {a1, a2, a3, 1, 0, 0}; }
  bool passes() const { return m0 == 1 && m1 == 0 && m2 == 0; }
};

struct State {
  float s1 = 0, s2 = 0;

  float second(const Svf& c, float x) {
    const float v3 = x - s2, v1 = c.a1 * s1 + c.a2 * v3, v2 = s2 + c.a2 * s1 + c.a3 * v3;
    s1 = 2 * v1 - s1;
    s2 = 2 * v2 - s2;
    return c.m0 * x + c.m1 * v1 + c.m2 * v2;
  }
  float first(const Svf& c, float x) {
    const float v = (x - s1) * c.a1, low = v + s1;
    s1 = low + v;
    return c.m0 * x + c.m2 * low;
  }
};

// The sound going in and coming out, for the screen to draw.
struct Tap {
  static constexpr int kSize = 4096;
  float pre[kSize] = {}, post[kSize] = {};
  int at = 0;

  // `half` is pre or post; both are written before `advance`.
  void write(float* half, const float* const* x, int channels, int n) const {
    for (int i = 0; i < n; ++i)
      half[(at + i) % kSize] = channels == 2 ? 0.5f * (x[0][i] + x[1][i]) : x[0][i];
  }
  void advance(int n) { at = (at + n) % kSize; }
  void clear() {
    std::fill_n(pre, kSize, 0.f);
    std::fill_n(post, kSize, 0.f);
  }
  // Oldest first: kSize samples of what went in, then of what came out.
  void read(float* out) const {
    for (int i = 0; i < kSize; ++i) {
      out[i] = pre[(at + i) % kSize];
      out[kSize + i] = post[(at + i) % kSize];
    }
  }
};

struct Band {
  struct Settings {
    float on, type, hz, db, q, slope, threshold, range, attack, release, channels;
  };
  static_assert(sizeof(Settings) == kBandParams * sizeof(float), "one float a parameter");

  Settings set = {0, 0, 1000, 0, 0.71f, 12, -24, 0, 10, 120, 0};
  // Sections in use, and how many are wanted once those on their way out have faded.
  int sections = 0, wanted = 0;
  bool second[kSections] = {};
  Svf now[kSections], target[kSections];
  State state[kSections][2];
  // A dynamic band's section at each step of gain, from `lowest` up.
  Svf table[kTable];
  int steps = 0;
  float lowest = 0, width = 1;
  // The detector's filter, its envelope and how far the gain has moved, in dB.
  Svf ear;
  State earState[2];
  float envelope = 0, moved = 0;
  float attack = 0, release = 0, hold = 0;
  bool active = false;      // whether it changes the sound, now or at the end of this block
  bool dynamic = false;

  void clear() {
    for (auto& s : state) s[0] = s[1] = State();
    earState[0] = earState[1] = State();
    envelope = moved = 0;
  }
};

class Contour {
 public:
  // `p` holds kParams numbers. Only the bands that changed are designed again.
  void set(const float* p) {
    for (int i = 0; i < kBands; ++i) {
      Band::Settings s;
      std::memcpy(&s, p + i * kBandParams, sizeof s);
      keep(s);
      Band& b = band_[i];
      if (std::memcmp(&s, &b.set, sizeof s) == 0) continue;
      // A band that changes shape keeps its state and glides over.
      b.set = s;
      design(b);
    }
  }

  // Forgets the sound. The next block starts as set, without gliding.
  void clear() {
    for (Band& b : band_) {
      b.clear();
      if (b.dynamic) b.now[0] = b.target[0] = at(b, b.set.db);
    }
    heard_[0] = heard_[1] = State();
    listening_ = -1;
    phase_ = 0;
    fresh_ = true;
  }

  // How far each band's gain has moved from where it is set, in dB.
  void moves(float* out) const {
    for (int i = 0; i < kBands; ++i) {
      const Band& b = band_[i];
      out[i] = b.active && b.dynamic ? moveOf(b, b.moved) : 0;
    }
  }

  // Plays only what the band hears, while it is held. -1 for none.
  void listen(int band) { listening_ = band >= 0 && band < kBands ? band : -1; }

  // Runs over one or two channels in place, `n` at most a block.
  void process(float* const* x, int channels, int n) {
    // Moving bands change their filters every kUpdate samples counted from the start of the
    // sound, wherever the blocks fall.
    const int phase = phase_;
    phase_ = (phase_ + n) % kUpdate;
    if (listening_ >= 0) return hear(x, channels, n);
    if (fresh_)
      for (Band& b : band_)
        for (int k = 0; k < b.sections; ++k) b.now[k] = b.target[k];
    fresh_ = false;
    // Every detector hears what came in, not what the bands before it left.
    float in[2][kLargest];
    bool copied = false;
    for (const Band& b : band_) {
      if (!b.active || !b.dynamic) continue;
      for (int c = 0; c < channels; ++c) std::memcpy(in[c], x[c], size_t(n) * sizeof(float));
      copied = true;
      break;
    }
    for (Band& b : band_) {
      if (!b.active) continue;
      run(b, x, copied ? in : nullptr, channels, n, phase);
    }
  }

 private:
  static constexpr int kLargest = 128;

  static void keep(Band::Settings& s) {
    auto limit = [](float v, float low, float high) { return std::isfinite(v) ? std::min(high, std::max(low, v)) : low; };
    s.on = s.on > 0.5f ? 1 : 0;
    s.type = std::floor(limit(s.type, 0, 5));
    s.hz = limit(s.hz, 10, 22000);
    s.db = limit(s.db, -24, 24);
    s.q = limit(s.q, 0.1f, 40);
    s.slope = 6 * std::floor(limit(s.slope, 6, 48) / 6);
    s.threshold = limit(s.threshold, -60, 0);
    s.range = limit(s.range, -24, 24);
    s.attack = limit(s.attack, 0.1f, 200);
    s.release = limit(s.release, 5, 2000);
    s.channels = std::floor(limit(s.channels, 0, 4));
  }

  static bool isCut(Type t) { return t == Type::LowCut || t == Type::HighCut; }

  static Shape shapeOf(Type t) {
    switch (t) {
      case Type::LowShelf: return Shape::LowShelf;
      case Type::HighShelf: return Shape::HighShelf;
      case Type::Tilt: return Shape::Tilt;
      default: return Shape::Bell;
    }
  }

  void design(Band& b) {
    const Type type = Type(int(b.set.type));
    const bool on = b.set.on > 0.5f;
    b.dynamic = on && !isCut(type) && b.set.range != 0;
    const bool flat = !isCut(type) && b.set.db == 0 && !b.dynamic;
    if (!on || flat) {
      for (int k = 0; k < b.sections; ++k) b.target[k] = b.target[k].idle();
      return;
    }
    const int before = b.active ? b.sections : 0;
    if (isCut(type)) designCut(b, type);
    else designGain(b, type);
    // A section coming in starts as nothing and fades up over the block, and one no longer
    // wanted fades out.
    for (int k = before; k < b.wanted; ++k) b.now[k] = b.target[k].idle();
    for (int k = b.wanted; k < before; ++k) b.target[k] = b.now[k].idle();
    b.sections = std::max(before, b.wanted);
    if (b.dynamic) {
      const Shape ear = type == Type::LowShelf ? Shape::HighCut : type == Type::Bell ? Shape::Bell : Shape::LowCut;
      b.ear = bandPass(ear, b.set.hz, type == Type::Bell ? b.set.q : 0.71f);
      b.attack = float(1 - std::exp(-1.0 / (0.001 * b.set.attack * kSampleRate)));
      b.release = float(1 - std::exp(-1.0 / (0.001 * b.set.release * kSampleRate)));
      // The envelope bridges the gaps between a wave's peaks: four cycles' worth, but never
      // so long as to stand in the way of the release.
      const double bridge = std::min(0.02, std::max(0.002, 4.0 / b.set.hz));
      b.hold = float(std::exp(-1.0 / (bridge * kSampleRate)));
    } else {
      b.moved = 0;
    }
    b.active = true;
  }

  // The filter a band listens through: a band-pass of unity gain at its centre for a bell, and
  // the side of the spectrum a shelf or tilt works on.
  static Svf bandPass(Shape side, float hz, float q) {
    const float g = std::tan(kPi * std::min(hz, 20000.f) / float(kSampleRate)), k = 1 / q;
    Svf s;
    s.a1 = 1 / (1 + g * (g + k));
    s.a2 = g * s.a1;
    s.a3 = g * s.a2;
    s.m0 = side == Shape::LowCut ? 1.f : 0.f;
    s.m1 = side == Shape::Bell ? k : side == Shape::LowCut ? -k : 0.f;
    s.m2 = side == Shape::LowCut ? -1.f : side == Shape::HighCut ? 1.f : 0.f;
    return s;
  }

  // A design follows from its numbers alone, never from what was there before, so that playback
  // from any point and export arrive at the same filter. `fit` carries only from one step of a
  // band's table to the next.
  static Svf designOne(Shape shape, double hz, double db, double q, Fit fit = Fit()) {
    return designFrom(shape, hz, db, q, fit);
  }

  static Svf designFrom(Shape shape, double hz, double db, double q, Fit& fit) {
    Design d(shape, hz, db, q);
    d.solve(fit);
    const bool second = shape != Shape::Tilt && shape != Shape::LowCut1 && shape != Shape::HighCut1;
    return Svf::from(d.biquad(fit), second);
  }

  void designGain(Band& b, Type type) {
    const Shape shape = shapeOf(type);
    b.wanted = 1;
    b.second[0] = shape != Shape::Tilt;
    if (!b.dynamic) {
      b.target[0] = designOne(shape, b.set.hz, b.set.db, b.set.q);
      return;
    }
    const float far = std::min(24.f, std::max(-24.f, b.set.db + b.set.range));
    b.lowest = std::min(b.set.db, far);
    const float span = std::max(b.set.db, far) - b.lowest;
    b.steps = std::max(2, 1 + int(std::ceil(span / kGainStep)));
    b.width = std::max(1e-6f, span / float(b.steps - 1));
    Fit fit;
    for (int i = 0; i < b.steps; ++i) {
      const float db = b.lowest + span * float(i) / float(b.steps - 1);
      b.table[i] = designFrom(shape, b.set.hz, db, b.set.q, fit);
    }
    // A band already running takes its new table at its next update.
    if (!b.active) b.target[0] = at(b, b.set.db + moveOf(b, b.moved));
  }

  void designCut(Band& b, Type type) {
    const bool low = type == Type::LowCut;
    const int order = int(b.set.slope) / 6, pairs = order / 2;
    b.wanted = pairs + order % 2;
    for (int k = 0; k < pairs; ++k) {
      // Butterworth's pole pairs. Width works on the most resonant of them.
      double q = 1 / (2 * std::sin((2 * k + 1) * double(kPi) / (2 * order)));
      if (k == 0) q = std::min(40.0, q * b.set.q / std::sqrt(0.5));
      b.second[k] = true;
      b.target[k] = designOne(low ? Shape::LowCut : Shape::HighCut, b.set.hz, 0, q);
    }
    if (order % 2) {
      b.second[pairs] = false;
      b.target[pairs] = designOne(low ? Shape::LowCut1 : Shape::HighCut1, b.set.hz, 0, 1);
    }
  }

  // The section for a gain between the designed steps.
  static Svf at(const Band& b, float db) {
    const float t = std::min(float(b.steps - 1), std::max(0.f, (db - b.lowest) / b.width));
    const int i = std::min(b.steps - 2, int(t));
    return b.table[i].towards(b.table[i + 1], t - float(i));
  }

  // How far the gain moves for `over` dB above the threshold.
  static float moveOf(const Band& b, float over) {
    return b.set.range < 0 ? -over : over;
  }

  void run(Band& b, float* const* x, const float (*in)[kLargest], int channels, int n, int phase) {
    const Channels which = Channels(int(b.set.channels));
    const bool stereo = channels == 2;
    if (!stereo && which == Channels::Sides) return;
    float m[kLargest], s[kLargest];
    float* lane[2] = {x[0], stereo ? x[1] : nullptr};
    int lanes = channels;
    if (stereo && (which == Channels::Mid || which == Channels::Sides)) {
      for (int i = 0; i < n; ++i) {
        m[i] = 0.5f * (x[0][i] + x[1][i]);
        s[i] = 0.5f * (x[0][i] - x[1][i]);
      }
      lane[0] = which == Channels::Mid ? m : s;
      lanes = 1;
    } else if (stereo && which != Channels::Both) {
      lane[0] = x[which == Channels::Right ? 1 : 0];
      lanes = 1;
    }

    if (b.dynamic) runMoving(b, lane, lanes, in, which, stereo, n, phase);
    else runStill(b, lane, lanes, n);

    if (stereo && (which == Channels::Mid || which == Channels::Sides))
      for (int i = 0; i < n; ++i) {
        x[0][i] = m[i] + s[i];
        x[1][i] = m[i] - s[i];
      }

    // Sections that have faded out are let go, and a band with none left stops costing.
    while (b.sections > b.wanted && b.now[b.sections - 1].passes()) {
      --b.sections;
      b.state[b.sections][0] = b.state[b.sections][1] = State();
    }
    // A moving band that rests flat still has to listen.
    bool passes = !b.dynamic;
    for (int k = 0; k < b.sections; ++k) passes = passes && b.now[k].passes() && b.target[k].passes();
    if (passes) {
      b.active = false;
      b.clear();
    }
  }

  void runStill(Band& b, float* const* lane, int lanes, int n) {
    for (int k = 0; k < b.sections; ++k) {
      const Svf from = b.now[k], to = b.target[k];
      const bool gliding = std::memcmp(&from, &to, sizeof from) != 0;
      for (int c = 0; c < lanes; ++c) {
        State st = b.state[k][c];
        float* v = lane[c];
        if (gliding) {
          for (int i = 0; i < n; ++i) {
            const Svf now = from.towards(to, float(i + 1) / float(n));
            v[i] = b.second[k] ? st.second(now, v[i]) : st.first(now, v[i]);
          }
        } else if (b.second[k]) {
          for (int i = 0; i < n; ++i) v[i] = st.second(to, v[i]);
        } else {
          for (int i = 0; i < n; ++i) v[i] = st.first(to, v[i]);
        }
        b.state[k][c] = flushed(st);
      }
      b.now[k] = to;
    }
  }

  void runMoving(Band& b, float* const* lane, int lanes, const float (*in)[kLargest], Channels which, bool stereo,
                 int n, int phase) {
    const float limit = std::abs(std::min(24.f, std::max(-24.f, b.set.db + b.set.range)) - b.set.db);
    for (int from = 0, count = 0; from < n; from += count) {
      const int done = (phase + from) % kUpdate;
      count = std::min(kUpdate - done, n - from);
      for (int i = from; i < from + count; ++i) {
        // What the band hears, of the channels it works on.
        float heard = 0;
        if (stereo && (which == Channels::Mid || which == Channels::Sides)) {
          const float v = 0.5f * (which == Channels::Mid ? in[0][i] + in[1][i] : in[0][i] - in[1][i]);
          heard = std::abs(b.earState[0].second(b.ear, v));
        } else if (stereo && which == Channels::Both) {
          heard = std::max(std::abs(b.earState[0].second(b.ear, in[0][i])), std::abs(b.earState[1].second(b.ear, in[1][i])));
        } else {
          heard = std::abs(b.earState[0].second(b.ear, in[stereo && which == Channels::Right ? 1 : 0][i]));
        }
        // Peaks at once, and lets go slowly enough not to follow the wave itself.
        b.envelope = heard > b.envelope ? heard : b.envelope * b.hold;
        const float over = std::min(limit, std::max(0.f, gainToDb(b.envelope) - b.set.threshold));
        b.moved += (over - b.moved) * (over > b.moved ? b.attack : b.release);
      }
      // Across these samples the filter goes from where it was to what the group before asked.
      const Svf was = b.now[0], next = b.target[0];
      for (int c = 0; c < lanes; ++c) {
        State st = b.state[0][c];
        float* v = lane[c] + from;
        for (int i = 0; i < count; ++i) {
          const Svf now = was.towards(next, float(done + i + 1) / float(kUpdate));
          v[i] = b.second[0] ? st.second(now, v[i]) : st.first(now, v[i]);
        }
        b.state[0][c] = flushed(st);
      }
      if (done + count == kUpdate) {
        b.now[0] = next;
        b.target[0] = at(b, b.set.db + moveOf(b, b.moved));
      }
    }
    if (!(b.envelope > 1e-12f)) b.envelope = 0;
    if (!(b.moved > 1e-6f)) b.moved = 0;
    b.earState[0] = flushed(b.earState[0]);
    b.earState[1] = flushed(b.earState[1]);
  }

  void hear(float* const* x, int channels, int n) {
    const Band& b = band_[listening_];
    const Type type = Type(int(b.set.type));
    const Shape side = type == Type::LowShelf || type == Type::LowCut ? Shape::HighCut
                       : type == Type::HighShelf || type == Type::HighCut || type == Type::Tilt ? Shape::LowCut
                                                                                               : Shape::Bell;
    const Svf filter = bandPass(side, b.set.hz, side == Shape::Bell ? b.set.q : 0.71f);
    for (int c = 0; c < channels; ++c)
      for (int i = 0; i < n; ++i) x[c][i] = heard_[c].second(filter, x[c][i]);
  }

  static State flushed(State s) {
    if (!(std::abs(s.s1) > 1e-20f)) s.s1 = 0;
    if (!(std::abs(s.s2) > 1e-20f)) s.s2 = 0;
    return s;
  }

  Band band_[kBands];
  State heard_[2];
  int listening_ = -1;
  int phase_ = 0;
  bool fresh_ = true;
};

}  // namespace contour
