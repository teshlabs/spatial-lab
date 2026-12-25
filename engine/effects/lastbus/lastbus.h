#pragma once
#include <algorithm>
#include <cmath>
#include "../../core/math.h"
#include "../../core/peak.h"

// Last Bus Stop, the final limiter. In order: push, an optional rounding of the peaks, a slow
// stage for the body of the sound and a quick stage for the hits, both looking ahead. It comes
// out kLatency samples late whatever the settings. The plain safety limiter still follows it.
class LastBusStop {
 public:
  enum Style { Clear, Warm, Loud, kStyles };
  struct Settings {
    float pushDb = 0, ceilingDb = -1;
    float releaseMs = 100;       // 0 sets the release by the sound
    float lookMs = 5, punch = 0.5f, width = 1;
    int style = Clear;
    bool on = true;
  };

  static constexpr int kMaxLook = 480;                             // 10 ms
  static constexpr int kShaper = 32;                               // latency of the rounding stage
  static constexpr int kAudioDelay = FinePeak<64>::kDelay + kMaxLook - 1;
  static constexpr int kLatency = kShaper + kAudioDelay;

  LastBusStop() {
    for (int p = 0; p < kOver; ++p)
      for (int i = 0; i < 2 * kHalf; ++i) {
        const double t = i - kHalf + p / double(kOver), pi = 3.141592653589793;
        const double s = t == 0 ? 1 : std::sin(pi * t) / (pi * t);
        down_[p][i] = float(s * (0.5 + 0.5 * std::cos(pi * t / (kHalf + 1))));
      }
    for (int p = 0; p < kOver; ++p) {                              // each phase passes DC as it is
      double up = 0;
      for (int i = 0; i < 2 * kHalf; ++i) {
        const double t = i - (kHalf - 1) - p / double(kOver), pi = 3.141592653589793;
        const double s = t == 0 ? 1 : std::sin(pi * t) / (pi * t);
        up_[p][i] = float(s * (0.5 + 0.5 * std::cos(pi * t / (kHalf + 1))));
        up += up_[p][i];
      }
      for (float& v : up_[p]) v = float(v / up);
    }
    double sum = 0;
    for (const auto& phase : down_)
      for (float v : phase) sum += v;
    for (auto& phase : down_)
      for (float& v : phase) v = float(v / sum);
    reset();
  }

  void set(const Settings& s) {
    pushTarget_ = s.on ? dbToGain(s.pushDb) : 1.f;
    ceilingTarget_ = s.on ? s.ceilingDb - kMargin : kOpenDb;
    widthTarget_ = s.width;
    style_ = s.style;
    roundTarget_ = s.on && s.style != Clear ? 1.f : 0.f;
    lookTarget_ = std::min(kMaxLook, std::max(48, int(s.lookMs * 48 + 0.5f)));
    autoRelease_ = s.releaseMs <= 0;
    const float scale = s.style == Loud ? 0.6f : 1.f;
    release_ = pole(autoRelease_ ? 80.f : s.releaseMs * scale);
    attack_ = pole(2.f * std::pow(75.f, s.punch));
    quick_ = pole(s.style == Loud ? 15.f : 30.f);
  }

  void reset() {
    for (Ear& e : ears_) {
      e.peak.reset();
      std::fill(e.in, e.in + kRing, 0.f);
      std::fill(e.out, e.out + kRing, 0.f);
      std::fill(e.slow, e.slow + kRing, 1.f);
      for (int i = 0; i < kRing; ++i) e.total[i] = 0;
      for (auto& d : e.change) std::fill(d, d + kRing, 0.f);
      e.quickMin.clear();
      e.slowMin.clear();
      e.quickEnv = e.bodyEnv = e.holdEnv = 1;
      e.sum = 0;
    }
    time_ = 0;
    rounding_ = 0;
    reduction_ = 1;
    snap();
  }

  // Takes the settings at once, for the start of a render.
  void snap() {
    push_ = pushStep_ = pushTarget_;
    ceilingDb_ = ceilingTarget_;
    width_ = widthTarget_;
    round_ = roundTarget_;
    look_ = lookTarget_;
  }

  void process(float* left, float* right, int n) {
    float* io[2] = {left, right};
    for (int i = 0; i < n; ++i) {
      // Push is eased twice, so a turned knob leaves no corner in the gain.
      pushStep_ += 2 * kGlide * (pushTarget_ - pushStep_);
      push_ += 2 * kGlide * (pushStep_ - push_);
      ceilingDb_ += kGlide * (ceilingTarget_ - ceilingDb_);
      width_ += kGlide * (widthTarget_ - width_);
      round_ += kGlide * (roundTarget_ - round_);
      if (std::fabs(roundTarget_ - round_) < 1e-4f) round_ = roundTarget_;
      if ((i & 7) == 0) ceiling_ = dbToGain(ceilingDb_);

      float x[2];
      for (int e = 0; e < 2; ++e) {
        const float v = io[e][i] * push_;
        x[e] = std::fabs(v) < 1e4f ? v : 0.f;                      // also catches NaN
        ears_[e].in[time_ & kMask] = x[e];
      }
      float y[2];
      shape(y);

      // What gain each ear needs, then how much the two share it.
      float need[2], want[2];
      for (int e = 0; e < 2; ++e) {
        ears_[e].out[time_ & kMask] = y[e];
        const float peak = ears_[e].peak.over(y[e], ceiling_);
        need[e] = peak > ceiling_ ? ceiling_ / peak : 1.f;
      }
      const float both = std::min(need[0], need[1]);
      for (int e = 0; e < 2; ++e) want[e] = need[e] + width_ * (both - need[e]);

      if (look_ < lookTarget_) ++look_;
      else if (look_ > lookTarget_) --look_;

      // k is the sample the detector has just judged, o the one that leaves now.
      const long long k = time_ - FinePeak<64>::kDelay;
      const long long o = k - (kMaxLook - 1);
      for (int e = 0; e < 2; ++e) {
        Ear& ear = ears_[e];
        // The slow stage sees each peak held long enough to cover a bass note's half wave.
        const float held = ear.slowMin.push(want[e], k, kHold);
        follow(ear.holdEnv, held, held < ear.holdEnv ? attack_ : release_);
        if (autoRelease_) follow(ear.bodyEnv, held, held < ear.bodyEnv ? bodyAttack_ : bodyRelease_);
        else ear.bodyEnv = ear.holdEnv;
        const float slow = float(std::min(ear.holdEnv, ear.bodyEnv));
        ear.slow[k & kMask] = slow;

        // The quick stage takes what is left, and reaches it exactly by looking ahead.
        const float rest = std::min(1.f, want[e] / slow);
        const float least = ear.quickMin.push(rest, k, look_);
        follow(ear.quickEnv, least, least < ear.quickEnv ? 1.f : quick_);
        ear.sum += ear.quickEnv;
        ear.total[(k + 1) & kMask] = ear.sum;
        const float quick = float((ear.total[(o + look_) & kMask] - ear.total[o & kMask]) / look_);

        const float gain = o >= 0 ? ear.slow[o & kMask] * quick : 1.f;
        io[e][i] = ear.out[(time_ - kAudioDelay) & kMask] * gain;
        reduction_ = std::min(reduction_, gain);
      }
      ++time_;
    }
  }

  // The smallest gain used since the last call, as decibels of reduction (0 or less).
  float takeReduction() {
    const float r = reduction_;
    reduction_ = 1;
    return 20.f * std::log10(std::max(1e-4f, r));
  }

 private:
  static constexpr int kRing = 1024, kMask = kRing - 1;
  static constexpr int kOver = 4, kHalf = 16;
  static constexpr int kHold = 960;                                 // 20 ms
  static constexpr float kGlide = 0.004f;                           // about 5 ms
  static constexpr float kMargin = 0.3f;                            // dB under the asked ceiling
  static constexpr float kOpenDb = 60;                              // a ceiling nothing reaches
  static_assert(2 * kHalf == kShaper && kLatency < kRing, "the rings hold the latency");

  // The smallest of the values pushed in the last `window + 1` samples.
  template <int Size>
  struct Mins {
    float value[Size];
    long long at[Size];
    int head = 0, tail = 0;
    void clear() { head = tail = 0; }
    float push(float v, long long now, int window) {
      while (tail != head && value[(tail + Size - 1) % Size] >= v) tail = (tail + Size - 1) % Size;
      value[tail] = v;
      at[tail] = now;
      tail = (tail + 1) % Size;
      while (at[head] < now - window) head = (head + 1) % Size;
      return value[head];
    }
  };

  struct Ear {
    FinePeak<64> peak;
    float in[kRing], out[kRing], slow[kRing], change[kOver][kRing];
    double total[kRing], sum;
    Mins<kMaxLook + 2> quickMin;
    Mins<kHold + 2> slowMin;
    double quickEnv, bodyEnv, holdEnv;                     // float stalls short of 1
  };

  // One step towards `to`, landing on it once the rest is too small to hear.
  static void follow(double& env, float to, float step) {
    env += step * (to - env);
    if (std::fabs(to - env) < 1e-7) env = to;
  }

  static float pole(float ms) { return 1.f - std::exp(-1.f / (0.001f * ms * 48000.f)); }

  // Rounds what stands above the knee, at four times the rate so that what it adds does not
  // fold back. Only the change is filtered and added to the delayed input, so a sound that
  // stays under the knee passes bit for bit.
  void shape(float* y) {
    const long long j = time_ - kHalf, c = j - kHalf;
    for (int e = 0; e < 2; ++e) y[e] = ears_[e].in[c & kMask];
    const bool wanted = round_ > 0;
    if (!wanted && rounding_ == 0) return;

    float up[2][kOver] = {};
    if (wanted) {
      for (int e = 0; e < 2; ++e)
        for (int p = 0; p < kOver; ++p) {
          float v = 0;
          for (int i = 0; i < 2 * kHalf; ++i) v += up_[p][i] * ears_[e].in[(j - (kHalf - 1) + i) & kMask];
          up[e][p] = v;
        }
    }
    const float top = ceiling_ * dbToGain(style_ == Loud ? 0.5f : 1.f);
    const float knee = ceiling_ * dbToGain(style_ == Loud ? -2.f : -4.f);
    for (int p = 0; p < kOver; ++p) {
      const float al = std::fabs(up[0][p]), ar = std::fabs(up[1][p]), most = std::max(al, ar);
      for (int e = 0; e < 2; ++e) {
        const float own = e ? ar : al, level = own + width_ * (most - own);
        float change = 0;
        if (wanted && level > knee) {
          const float held = knee + (top - knee) * std::tanh((level - knee) / (top - knee));
          const float gain = 1 + round_ * (held / level - 1);
          change = up[e][p] * (gain - 1);
          reduction_ = std::min(reduction_, gain);
          rounding_ = 4 * kHalf;
        }
        ears_[e].change[p][j & kMask] = change;
      }
    }
    if (rounding_ > 0) --rounding_;
    for (int e = 0; e < 2; ++e) {
      float v = 0;
      for (int p = 0; p < kOver; ++p)
        for (int i = 0; i < 2 * kHalf; ++i) v += down_[p][i] * ears_[e].change[p][(c - kHalf + i) & kMask];
      y[e] += v;
    }
  }

  Ear ears_[2];
  float up_[kOver][2 * kHalf], down_[kOver][2 * kHalf];
  long long time_ = 0;
  int rounding_ = 0, style_ = Clear, look_ = 240, lookTarget_ = 240;
  float push_ = 1, pushStep_ = 1, pushTarget_ = 1, ceilingDb_ = -1, ceilingTarget_ = -1, ceiling_ = 0.87f;
  float width_ = 1, widthTarget_ = 1, round_ = 0, roundTarget_ = 0, reduction_ = 1;
  float attack_ = 0.001f, release_ = 0.0002f, quick_ = 0.0007f;
  const float bodyAttack_ = pole(300), bodyRelease_ = pole(1200);
  bool autoRelease_ = false;
};
