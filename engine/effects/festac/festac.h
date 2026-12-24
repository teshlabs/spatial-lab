#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include "../../core/delay.h"
#include "../../core/math.h"
#include "../saturator/oversample.h"

// Festac: a two-track tape machine. The record current, with a bias far above hearing added to
// it, magnetises the tape as Jiles and Atherton describe; playing it back loses treble at the
// head and gains a bump in the bass, and the transport does not run quite steadily.
//
// The tape follows J. Chowdhury, "Real-time physical modelling for analog tape machines", DAFx
// 2019: its equation for dM/dt, its constants for ferric oxide, the bias added to the input, and
// its playback losses. It is solved by two-step Runge-Kutta at four times the rate.
namespace festac {

enum Param { kLevel, kBias, kBump, kWobble, kHiss, kOutput, kSpeed, kTape, kParams };
constexpr int kFactor = 4;
constexpr int kTaps = 63, kHalf = kTaps / 2;     // of the playback losses
constexpr int kBase = 160;                       // samples the wobble swings either side of
// The bottom of the Hiss knob, where there is none.
constexpr float kNoHiss = -81;

inline int latency() { return Oversampled::latency(kFactor) + kHalf + kBase; }

inline float kept(int k, float v) {
  static constexpr float low[kParams] = {-12, 0, 0, 0, kNoHiss, -18, 0, 0};
  static constexpr float high[kParams] = {18, 2, 6, 1, -50, 12, 2, 2};
  return std::min(high[k], std::max(low[k], v));
}

// The magnetisation of the tape as the field on it moves.
class Hysteresis {
 public:
  void clear() { m_ = h_ = 0; }

  // The magnetisation after the field has moved to `h`, both in A/m.
  float tick(float h) {
    const float dh = h - h_, d = dh >= 0 ? 1.f : -1.f;
    const float middle = m_ + 0.5f * dh * slope(m_, h_, d);
    float out = m_ + dh * slope(middle, h_ + 0.5f * dh, d);
    if (!(std::fabs(out) < 2 * kSaturation)) out = 0;   // never, short of a broken input
    m_ = out;
    h_ = h;
    return out;
  }

 private:
  // Ferric oxide, from the paper.
  static constexpr float kSaturation = 3.5e5f, kShape = 22e3f, kWidth = 27e3f, kReversible = 0.17f,
                         kCoupling = 1.6e-3f;

  // dM/dH with the field moving in direction d.
  static float slope(float m, float h, float d) {
    const float q = (h + kCoupling * m) * (1 / kShape), q2 = q * q;
    // The Langevin function, coth(q) - 1/q, and its slope. coth is a ratio of polynomials, and
    // past 4.5 it is 1 to a part in ten thousand.
    float langevin, rise;
    if (std::fabs(q) > 0.05f) {
      const float inverse = 1 / q;
      const float coth = std::fabs(q) > 4.5f ? std::copysign(1.f, q)
          : (10395 + q2 * (4725 + q2 * (210 + q2))) / (q * (10395 + q2 * (1260 + q2 * 21)));
      langevin = coth - inverse;
      rise = inverse * inverse - coth * coth + 1;
    } else {
      langevin = q * (1.f / 3) * (1 - q2 * (1.f / 15));
      rise = 1.f / 3 - q2 * (1.f / 15);
    }
    const float left = kSaturation * langevin - m;
    const float irreversible =
        d * left > 0 ? (1 - kReversible) * left / ((1 - kReversible) * d * kWidth - kCoupling * left) : 0.f;
    const float reversible = kReversible * kSaturation / kShape * rise;
    return (irreversible + reversible) / (1 - kCoupling * reversible);
  }

  float m_ = 0, h_ = 0;
};

// What differs between the three tapes: how hard the signal is put on them, how far the tape
// stands from the head (micrometres), and how unsteadily it runs.
struct Kind { float drive, spacing, wobble; };
constexpr Kind kKinds[3] = {{0.5f, 0.35f, 1}, {1, 0.7f, 1}, {1.4f, 1.7f, 1.8f}};
// Under, middle and over: the bias in A/m, what the gain of tape and bias comes to at 1 kHz, and
// how much brighter or duller the machine is left, in dB well up the band.
struct Biasing { float current, gain, treble; };
constexpr Biasing kBiasing[3] = {{5000, 5.05f, 1}, {16000, 5.02f, 0}, {28000, 4.5f, -1.5f}};

// The biased tape, solved as here, takes treble of its own, the more the less the bias. At
// ordinary levels it does so as a fixed filter would, and the recording equaliser of a machine is
// set up to undo it. Measured at -24 dBFS, in dB from 1 kHz (test_festac.cpp).
constexpr int kMeasured = 13;
constexpr float kMeasuredHz[kMeasured] = {100,   1000,  2000,  4000,  6000,  8000, 10000,
                                          12000, 14000, 16000, 18000, 20000, 22000};
constexpr float kTapeLoses[3][kMeasured] = {
    {1.04f, 0, -2.07f, -5.40f, -7.46f, -8.82f, -9.67f, -10.27f, -10.67f, -10.84f, -11.20f, -11.36f, -11.48f},
    {0.12f, 0, -0.31f, -1.32f, -2.49f, -3.57f, -4.47f, -5.20f, -5.79f, -6.15f, -6.63f, -6.93f, -7.18f},
    {0.03f, 0, -0.10f, -0.47f, -0.97f, -1.50f, -2.00f, -2.44f, -2.82f, -3.05f, -3.41f, -3.63f, -3.81f}};

inline double tapeLoses(double hz, int bias) {
  if (hz <= kMeasuredHz[0]) return kTapeLoses[bias][0];
  for (int i = 1; i < kMeasured; ++i)
    if (hz <= kMeasuredHz[i]) {
      const double t = (hz - kMeasuredHz[i - 1]) / double(kMeasuredHz[i] - kMeasuredHz[i - 1]);
      return kTapeLoses[bias][i - 1] + t * double(kTapeLoses[bias][i] - kTapeLoses[bias][i - 1]);
    }
  return kTapeLoses[bias][kMeasured - 1];
}
constexpr float kIps[3] = {7.5f, 15, 30};
constexpr float kBumpHz[3] = {45, 75, 135};
constexpr float kWobbleFor[3] = {1.5f, 1, 0.7f};
// The field, in A/m, that a full-scale sample makes on the middle tape at Level 0.
constexpr float kField = 30000;

// How much of each frequency the machine gives back: what what the spacing and the width of its
// gap lose, and the bias's lean on the treble. The loss from the thickness of the tape is left
// out, as recording equalisation makes it up.
inline double response(double hz, int speed, int tape, int bias) {
  const double v = double(kIps[speed]) * 0.0254, k = 2 * 3.141592653589793 * hz / v;
  const double spacing = std::exp(-k * double(kKinds[tape].spacing) * 1e-6);
  const double x = k * 4e-6 / 2;                 // a 4 micrometre gap
  const double gap = x < 1e-6 ? 1.0 : std::sin(x) / x;
  const double lean = std::pow(10.0, double(kBiasing[bias].treble) / 20 * hz * hz / (hz * hz + 6000.0 * 6000.0));
  return spacing * gap * lean;
}

class Tape {
 public:
  void clear() { *this = Tape(); }

  void set(const float* p) {
    float next[kParams];
    for (int k = 0; k < kParams; ++k) next[k] = kept(k, p[k]);
    const int speed = int(next[kSpeed] + 0.5f), tape = int(next[kTape] + 0.5f), bias = int(next[kBias] + 0.5f);
    if (speed != speed_ || tape != tape_ || bias != bias_ || fresh_) {
      speed_ = speed;
      tape_ = tape;
      bias_ = bias;
      design();
    }
    for (int k = 0; k < kParams; ++k) to_[k] = next[k];
  }

  // The level going out on each channel, in VU: a sine peaking at -18 dBFS reads 0.
  float level(int c) const { return 10 * std::log10(2 * power_[c] + 1e-12f) + 18; }

  // One block of one or two channels, in place, `n` samples at most 128. The sound comes out
  // latency() samples late, also when off.
  void process(float* const* x, int channels, int n, const Oversampled::Filters& filters, bool on) {
    if (fresh_) {
      fresh_ = false;
      now_ = goal();
      std::copy_n(taps_, kTaps, tapsNow_);
      bumpDb_ = to_[kBump];
      bumpHz_ = kBumpHz[speed_];
      live_ = on;
      wet_ = on ? 1.f : 0.f;
    } else if (on && !live_) {
      // Switched on: the machine runs unheard until what it holds is the sound as it now is.
      live_ = true;
      priming_ = latency() + 64;
      for (Channel& ch : channel_) ch.empty();
    }
    const float wetTo = on && priming_ <= 0 ? 1.f : 0.f;
    priming_ = std::max(0, priming_ - n);
    const Goal from = now_, to = glide(now_, goal(), float(n) / 128.f);
    now_ = to;
    const float wetFrom = wet_;
    wet_ = wetTo;
    if (!on && wetFrom == 0) live_ = false;
    bumpDb_ += 0.25f * (to_[kBump] - bumpDb_);
    bumpHz_ += 0.25f * (kBumpHz[speed_] - bumpHz_);
    tuneBump();
    float taps[kTaps];
    std::copy_n(tapsNow_, kTaps, taps);
    for (int k = 0; k < kTaps; ++k) tapsNow_[k] += 0.25f * (taps_[k] - tapsNow_[k]);
    const int late = latency();
    for (int i = 0; i < n; ++i) {
      const float t = float(i + 1) / float(n);
      const Goal g = mix(from, to, t);
      const float wet = wetFrom + (wet_ - wetFrom) * t;
      // The transport: slow wow and quicker flutter move where the tape is read.
      wow_ += 0.55f / 48000;
      if (wow_ >= 1) wow_ -= 1;
      flutter_ += 9.3f / 48000;
      if (flutter_ >= 1) flutter_ -= 1;
      const float swing = g.wow * std::sin(2 * kPi * wow_) + g.flutter * std::sin(2 * kPi * flutter_);
      for (int c = 0; c < channels; ++c) {
        Channel& ch = channel_[c];
        ch.dry.push(x[c][i]);
        const float dry = ch.dry.read(late);
        if (!live_) {
          x[c][i] = dry;
          continue;
        }
        int phase = 0;
        const float played = ch.over.tick(filters, kFactor, x[c][i] * g.in, [&](float v) {
          // The bias at a quarter of the oversampled rate, 48 kHz; the filters take it out again.
          const float bias = g.bias * kBiasWave[phase++ & 3];
          return ch.tape.tick(v + bias) * g.back;
        });
        // What the tape has kept of its first magnetising is not heard: no head plays a steady flux.
        ch.held = played - ch.last + 0.999f * ch.held;
        ch.last = played;
        if (std::fabs(ch.held) < 1e-15f) ch.held = 0;
        ch.losses.push(ch.held);
        float y = 0;
        for (int k = 0; k < kTaps; ++k) y += (taps[k] + (tapsNow_[k] - taps[k]) * t) * ch.losses.read(k);
        // The head bump.
        const double bumped = b0_ * y + ch.s1;
        ch.s1 = b1_ * y - a1_ * bumped + ch.s2;
        ch.s2 = b2_ * y - a2_ * bumped;
        if (std::fabs(ch.s1) < 1e-20) ch.s1 = 0;
        ch.wobble.push(float(bumped));
        const float at = float(kBase) + swing;
        const int whole = int(at);
        const float f = at - float(whole);
        const float a = ch.wobble.read(whole - 1), b = ch.wobble.read(whole), cc = ch.wobble.read(whole + 1),
                    d = ch.wobble.read(whole + 2);
        float out = b + 0.5f * f * (cc - a + f * (2 * a - 5 * b + 4 * cc - d + f * (3 * (b - cc) + d - a)));
        // Hiss, a little brighter than white.
        const float white = noise(ch.seed);
        ch.low += 0.12f * (white - ch.low);
        out += g.hiss * (white - 0.6f * ch.low);
        out *= g.out;
        power_[c] += 0.00007f * (out * out - power_[c]);   // 300 ms
        x[c][i] = dry + wet * (out - dry);
      }
    }
  }

 private:
  static constexpr float kBiasWave[4] = {0.9553f, -0.2955f, -0.9553f, 0.2955f};

  // What a block glides between.
  struct Goal { float in, back, bias, out, hiss, wow, flutter; };

  Goal goal() const {
    const Kind& kind = kKinds[tape_];
    const float in = dbToGain(to_[kLevel]) * kind.drive * kField;
    // Full Wobble moves the pitch by a half of one per cent at 15 ips on a good tape.
    const float wobble = to_[kWobble] * kWobbleFor[speed_] * kind.wobble;
    Goal g;
    g.in = in;
    g.back = 1 / (kBiasing[bias_].gain * kind.drive * kField);
    g.bias = kBiasing[bias_].current;
    g.out = dbToGain(to_[kOutput]);
    // The knob reads the hiss's level in dBFS, RMS.
    g.hiss = to_[kHiss] > kNoHiss + 0.5f ? dbToGain(to_[kHiss]) * kNoiseScale : 0.f;
    g.wow = std::min(float(kBase - 3), 55.6f * wobble);
    g.flutter = 0.82f * wobble;
    return g;
  }

  static Goal mix(const Goal& a, const Goal& b, float t) {
    const auto at = [t](float x, float y) { return x + (y - x) * t; };
    return {at(a.in, b.in), at(a.back, b.back), at(a.bias, b.bias), at(a.out, b.out),
            at(a.hiss, b.hiss), at(a.wow, b.wow), at(a.flutter, b.flutter)};
  }

  static Goal glide(const Goal& a, const Goal& b, float step) {
    Goal g = mix(a, b, 0.25f * step);
    // The wobble creeps, as a change in it is a change in pitch.
    g.wow = a.wow + 0.02f * step * (b.wow - a.wow);
    return g;
  }

  // Uniform noise between -1 and 1, the same every time from the same start.
  static float noise(uint32_t& seed) {
    seed ^= seed << 13;
    seed ^= seed >> 17;
    seed ^= seed << 5;
    return float(int32_t(seed)) * (1.f / 2147483648.f);
  }

  // The playback losses, and the recording equaliser, as one linear-phase FIR: the response
  // sampled finely, turned back into samples and windowed.
  void design() {
    constexpr int kPoints = 128;
    double value[kPoints];
    for (int m = 0; m < kPoints; ++m) {
      const double hz = (m + 0.5) * 24000 / kPoints;
      value[m] = response(hz, speed_, tape_, bias_) * std::pow(10.0, -tapeLoses(hz, bias_) / 20);
    }
    double sum = 0, h[kHalf + 1];
    for (int n = 0; n <= kHalf; ++n) {
      double a = 0;
      for (int m = 0; m < kPoints; ++m) a += value[m] * std::cos(3.141592653589793 * (m + 0.5) * n / kPoints);
      h[n] = a / kPoints * (0.5 + 0.5 * std::cos(3.141592653589793 * n / (kHalf + 1)));
      sum += n ? 2 * h[n] : h[n];
    }
    for (int k = 0; k < kTaps; ++k) taps_[k] = float(h[std::abs(k - kHalf)] / sum);
  }

  // A peaking section (R. Bristow-Johnson, Audio EQ Cookbook) at the speed's bump.
  void tuneBump() {
    const double a = std::pow(10.0, double(bumpDb_) / 40);
    const double w = 2 * 3.141592653589793 * double(bumpHz_) / 48000, alpha = std::sin(w) / 2;
    const double a0 = 1 + alpha / a;
    b0_ = (1 + alpha * a) / a0;
    b1_ = -2 * std::cos(w) / a0;
    b2_ = (1 - alpha * a) / a0;
    a1_ = b1_;
    a2_ = (1 - alpha / a) / a0;
  }

  // RMS of the noise made above, undone.
  static constexpr float kNoiseScale = 1.897f;

  struct Channel {
    Oversampled over;
    Hysteresis tape;
    DelayLine<256> dry;
    DelayLine<64> losses;
    DelayLine<512> wobble;
    float held = 0, last = 0, low = 0;
    double s1 = 0, s2 = 0;
    uint32_t seed = 0;

    // All but the dry sound, which runs on.
    void empty() {
      over.clear();
      tape.clear();
      losses.clear();
      wobble.clear();
      held = last = low = 0;
      s1 = s2 = 0;
    }
  };
  static Channel channel(uint32_t seed) {
    Channel c;
    c.seed = seed;
    return c;
  }

  Channel channel_[2] = {channel(0x2f7b3a91u), channel(0x9d14c6e5u)};
  float to_[kParams] = {0, 1, 1.5f, 0.16f, kNoHiss, 0, 1, 1};
  float taps_[kTaps] = {}, tapsNow_[kTaps] = {};
  Goal now_ = {};
  float power_[2] = {};
  float wow_ = 0, flutter_ = 0, wet_ = 1, bumpDb_ = 0, bumpHz_ = 75;
  int priming_ = 0;
  bool live_ = true;
  double b0_ = 1, b1_ = 0, b2_ = 0, a1_ = 0, a2_ = 0;
  int speed_ = 1, tape_ = 1, bias_ = 1;
  bool fresh_ = true;
};

}  // namespace festac
