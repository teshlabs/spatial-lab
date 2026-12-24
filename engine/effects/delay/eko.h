#pragma once
// Eko: up to sixteen echoes of one sound, each a tap of one line, quieter, duller and, as set, a
// further turn around the head, higher and farther away. This file makes the echoes; the engine
// places each one.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include "../../core/math.h"

namespace eko {

constexpr int kEchoes = 16;
constexpr float kMaxMs = 2000.f;

// Memory the delay lines share, in pages, so that a short delay does not hold what a long one
// needs. Nothing is allocated while playing.
class Memory {
 public:
  static constexpr int kPageBits = 13;
  static constexpr int kPage = 1 << kPageBits;   // 0.17 s
  static constexpr int kPages = 512;             // 87 s in all

  Memory() {
    for (int i = 0; i < kPages; ++i) free_[i] = int16_t(kPages - 1 - i);
  }
  int take() { return left_ ? free_[--left_] : -1; }
  void give(int page) { free_[left_++] = int16_t(page); }
  float* page(int i) { return data_[i]; }
  int left() const { return left_; }

 private:
  float data_[kPages][kPage];
  int16_t free_[kPages];
  int left_ = kPages;
};

// One line: a ring of 43 s whose pages are taken as it is written and handed back once they are
// older than any echo can reach.
class Line {
 public:
  static constexpr int kRing = 256;              // pages
  static constexpr uint32_t kMask = kRing * Memory::kPage - 1;

  Line() { std::fill(table_, table_ + kRing, int16_t(-1)); }

  // Hands every page back.
  void clear(Memory& memory) {
    for (int16_t& page : table_) {
      if (page >= 0) memory.give(page);
      page = -1;
    }
    at_ = 0;
    short_ = false;
  }

  // Writes one sample; `keep` is how far back anything will read.
  void push(Memory& memory, float x, int keep) {
    const uint32_t i = at_ & kMask;
    const int slot = int(i >> Memory::kPageBits);
    const int offset = int(i & (Memory::kPage - 1));
    if (offset == 0) {
      const int held = std::min(kRing - 1, keep / Memory::kPage + 2);
      for (int back = held; back < kRing; ++back) {
        int16_t& old = table_[(slot - back + kRing) % kRing];
        if (old >= 0) memory.give(old);
        old = -1;
      }
      if (table_[slot] < 0) {
        table_[slot] = int16_t(memory.take());
        short_ = table_[slot] < 0;
      }
    }
    if (table_[slot] >= 0) memory.page(table_[slot])[offset] = x;
    ++at_;
  }

  // read(0) is the sample pushed last. What was never written, or has been handed back, is silence.
  float read(Memory& memory, int delay) const {
    if (uint32_t(delay) >= at_) return 0.f;
    const uint32_t i = (at_ - 1 - uint32_t(delay)) & kMask;
    const int page = table_[i >> Memory::kPageBits];
    return page < 0 ? 0.f : memory.page(page)[i & (Memory::kPage - 1)];
  }

  // Whether there was no memory left for the latest page.
  bool starved() const { return short_; }

 private:
  int16_t table_[kRing];
  uint32_t at_ = 0;
  bool short_ = false;
};

struct Settings {
  float timeMs = 300;
  int count = 5;
  float feedback = 0.45f;   // each echo's level against the one before
  float toneHz = 5000;      // highs fall from here, further for later echoes
  float bassHz = 20;        // lows are cut below this; 20 is off
  float drift = 0;          // 0 to 1: the pitch wavers, up to 25 cents
  float dirt = 0;           // 0 to 1: more saturation on each echo
  float blur = 0;           // 0 to 1: each echo smeared by all-passes
  float duckDb = 0;         // how far the echoes drop while the sound plays
  bool jump = true;         // a change of time cross-fades; off, it glides as tape would
};

class Eko {
 public:
  void attach(Memory* memory) { memory_ = memory; }

  void clear() {
    if (memory_) line_.clear(*memory_);
    for (Echo& e : echo_) e = {};
    time_ = from_ = 0;
    fade_ = kFade;
    env_ = 0;
    duck_ = 1;
    phase_[0] = phase_[1] = 0;
  }

  // Takes a block of the sound and fills out[k] with echo k + 1 for k below the count, not yet
  // turned down by the feedback. Returns the count.
  int process(const float* in, int n, const Settings& s, float out[][128]) {
    Memory& memory = *memory_;
    const int count = std::min(kEchoes, std::max(1, s.count));
    const float want = std::round(std::min(kMaxMs, std::max(1.f, s.timeMs)) * 48.f);
    if (time_ == 0) time_ = from_ = want;
    if (s.jump && want != time_ && fade_ >= kFade) {
      from_ = time_;
      time_ = want;
      fade_ = 0;
    }
    const float drift = std::min(1.f, std::max(0.f, s.drift));
    // A sine whose slope is 25 cents at full, plus a little flutter above it.
    const float wow = drift * kWow;
    const int keep = int(std::max(want, time_) * float(count)) + int(2 * kWow) + 8;
    const float tone = 1.f - std::exp(-2.f * kPi * std::min(20000.f, std::max(200.f, s.toneHz)) / 48000.f);
    const float bass = std::min(1000.f, std::max(20.f, s.bassHz));
    const float dirt = std::min(1.f, std::max(0.f, s.dirt));
    const float blur = std::min(1.f, std::max(0.f, s.blur));
    const float duck = std::min(24.f, std::max(0.f, s.duckDb));

    // What every echo shares is worked out first, then each echo in turn.
    float time[128], old[128], swing[128], mixing[128], quiet[128];
    for (int i = 0; i < n; ++i) {
      line_.push(memory, in[i] + 1e-18f, keep);
      if (!s.jump && time_ != want) {
        time_ += kGlide * (want - time_);
        if (std::fabs(want - time_) < 0.5f) time_ = want;
      }
      time[i] = time_;
      old[i] = from_;
      mixing[i] = fade_ >= kFade ? 1.f : float(++fade_) / kFade;
      swing[i] = 0;
      if (wow > 0) {
        swing[i] = wow * (std::sin(phase_[0]) + 0.04f * std::sin(phase_[1]));
        phase_[0] = advance(phase_[0], 0.6f);
        phase_[1] = advance(phase_[1], 5.3f);
      }
      // Fast to notice the sound, slow to let go.
      env_ = std::max(std::fabs(in[i]), env_ * kRelease);
      float to = 1.f;
      if (duck > 0) to = dbToGain(-duck * std::min(1.f, std::max(0.f, (20.f * std::log10(env_ + 1e-9f) + 36.f) / 18.f)));
      duck_ += kAttack * (to - duck_);
      quiet[i] = duck_;
    }

    for (int k = 0; k < count; ++k) {
      Echo& e = echo_[k];
      const float times = float(k + 1);
      // Each sample was pushed before any was read, so this one is that many further back.
      for (int i = 0; i < n; ++i) {
        float x = tap(memory, time[i] * times + swing[i], n - 1 - i);
        if (mixing[i] < 1) {
          const float was = tap(memory, old[i] * times + swing[i], n - 1 - i);
          x = was + mixing[i] * (x - was);
        }
        out[k][i] = x;
      }
      // Later echoes fall off from lower, as if filtered once more each time round.
      const float low = tone / times;
      for (int i = 0; i < n; ++i) out[k][i] = e.tone += low * (out[k][i] - e.tone);
      if (bass > 20) {
        const float a = 1.f - std::exp(-2.f * kPi * bass * (1.f + 0.25f * float(k)) / 48000.f);
        for (int i = 0; i < n; ++i) {
          e.bass += a * (out[k][i] - e.bass);
          out[k][i] -= e.bass;
        }
      }
      if (dirt > 0) saturate(e, out[k], n, 1.f + 3.f * dirt * std::sqrt(times));
      if (blur > 0)
        for (int i = 0; i < n; ++i) out[k][i] += blur * (e.smear(out[k][i], k) - out[k][i]);
      for (int i = 0; i < n; ++i) out[k][i] *= quiet[i];
    }
    for (int k = count; k < kEchoes; ++k) echo_[k] = {};
    return count;
  }

  bool starved() const { return line_.starved(); }

 private:
  static constexpr int kFade = 1024;
  static constexpr float kGlide = 1.f / (0.15f * 48000.f);
  // Samples either way for 25 cents at 0.6 Hz: (2^(25/1200) - 1) * 48000 / (2 pi 0.6).
  static constexpr float kWow = 185.f;
  static constexpr float kRelease = 0.999792f;   // 100 ms, which is 30 dB in a third of a second
  static constexpr float kAttack = 0.0042f;      // 5 ms
  static constexpr int kSmear = 1024;

  struct Echo {
    float tone = 0, bass = 0, last = 0;
    float one[kSmear] = {}, two[kSmear] = {};
    int at = 0;

    // Two Schroeder all-passes, longer for later echoes. The first of each sample comes through
    // at once, so an echo still arrives on time.
    float smear(float x, int k) {
      const int a = 113 + 17 * k, b = 337 + 41 * k;
      auto pass = [&](float* line, int length, float v) {
        const float delayed = line[(at - length + kSmear) % kSmear];
        const float y = 0.6f * v + delayed;
        line[at] = v - 0.6f * y;
        return y;
      };
      const float y = pass(two, b, pass(one, a, x));
      at = (at + 1) % kSmear;
      return y;
    }
  };

  static float advance(float phase, float hz) {
    phase += 2.f * kPi * hz / 48000.f;
    return phase > 2.f * kPi ? phase - 2.f * kPi : phase;
  }

  // The line `delay` samples before the one pushed `ago` samples ago.
  float tap(Memory& memory, float delay, int ago) const {
    const int whole = int(delay);
    const float rest = delay - float(whole);
    if (rest == 0.f) return line_.read(memory, whole + ago);
    const float a = line_.read(memory, whole + ago), b = line_.read(memory, whole + ago + 1);
    return a + rest * (b - a);
  }

  // x / sqrt(1 + x^2) driven, with its small-signal gain kept at one, and averaged over each step
  // (antiderivative anti-aliasing) so that driving it hard folds little back into the band. Its
  // antiderivative is sqrt(1 + x^2), which makes the average exactly (u + v) / (F(u) + F(v)).
  static void saturate(Echo& e, float* x, int n, float drive) {
    float v = drive * e.last, under = std::sqrt(1.f + v * v);
    for (int i = 0; i < n; ++i) {
      const float u = drive * x[i], over = std::sqrt(1.f + u * u);
      e.last = x[i];
      x[i] = (u + v) / (over + under) / drive;
      v = u;
      under = over;
    }
  }

  Memory* memory_ = nullptr;
  Line line_;
  Echo echo_[kEchoes];
  float time_ = 0, from_ = 0;
  int fade_ = kFade;
  float env_ = 0, duck_ = 1;
  float phase_[2] = {};
};

}  // namespace eko
