#pragma once
// Points in space heard through the head's own filters. A voice's input is transformed once per
// block and multiplied into shared output spectra: one for voices that stay where they are, one
// for the filters being left and one for the filters being moved to. The last two are turned
// into sound and cross-faded, so the whole pool needs four inverse FFTs however many move.
#include <atomic>
#include <algorithm>
#include <cmath>
#include <vector>
#include "../core/lanes.h"
#include "convolver.h"
#include "head.h"

class VoicePool {
 public:
  // Voices that sounds take and give back, then those set aside for fixed points.
  static constexpr int kVoices = 256;
  static constexpr int kFixed = 62;   // 36 virtual speakers, then an environment's 26 directions

  VoicePool() : voices_(kVoices + kFixed), taken_(kVoices) { reset(); }

  // The voice of fixed point `i`, which is always its own.
  static int fixed(int i) { return kVoices + i; }

  void reset() {
    for (auto& v : voices_) v = {};
    for (auto& flag : taken_) flag.store(false, std::memory_order_relaxed);
    used_ = 0;
  }

  int used() const { return used_.load(std::memory_order_relaxed); }
  // Blocks of silent voices left out since the pool was made, for tests.
  long skipped() const {
    long sum = 0;
    for (long n : skipped_) sum += n;
    return sum;
  }

  // How many blocks of each head filter are used: 2 for all 256 taps, 1 for the first 128,
  // which saves half the work of a moving voice.
  void setParts(int parts) { parts_ = std::min(Head::kParts, std::max(1, parts)); }

  // A free voice, or -1 when all are sounding. Lanes may take and give at the same time.
  int take() {
    for (int i = 0; i < kVoices; ++i) {
      bool free = false;
      if (taken_[size_t(i)].load(std::memory_order_relaxed) ||
          !taken_[size_t(i)].compare_exchange_strong(free, true, std::memory_order_acquire))
        continue;
      voices_[size_t(i)] = {};
      used_.fetch_add(1, std::memory_order_relaxed);
      return i;
    }
    return -1;
  }

  void give(int index) {
    if (taken_[size_t(index)].exchange(false, std::memory_order_release))
      used_.fetch_sub(1, std::memory_order_relaxed);
  }

  // Clears the sums of the first `lanes` lanes for a new block.
  void begin(int lanes = 1) {
    lanes_ = lanes;
    for (int l = 0; l < lanes; ++l) {
      Sums& sums = sums_[l];
      for (auto* sum : {&sums.steady, &sums.from, &sums.to})
        for (auto& ear : *sum) std::fill(ear, ear + Head::kStride, 0.f);
      sums.moving = false;
    }
  }

  // Empties a voice's history, so that it next starts from silence.
  void silence(int index) {
    voices_[size_t(index)] = {};
  }

  // One block of one voice, heard from the measured direction `direction`.
  // With `right` at -1 the right ear gets the voice turned over, which is how a difference
  // between the ears is added to a voice that carries what they share.
  void add(const RealFft& fft, const Head& head, int index, const float* in, int direction, float right = 1) {
    Voice& v = voices_[size_t(index)];
    // Once every block its filters still reach is silent it adds nothing that can be heard, so
    // none of the work is done. Silent here is under -240 dB, which takes in the trace the
    // engine leaves to keep its filters out of denormal numbers.
    const bool silent = std::all_of(in, in + kBlock, [](float x) { return std::fabs(x) < kSilent; });
    v.quiet = silent ? std::min(v.quiet + 1, Head::kParts + 2) : 0;
    if (v.quiet > Head::kParts + 1) {
      v.direction = direction;
      ++skipped_[tlsLane];
      return;
    }
    float block[kFftSize];
    std::copy(v.last, v.last + kBlock, block);
    std::copy(in, in + kBlock, block + kBlock);
    std::copy(in, in + kBlock, v.last);
    v.newest = (v.newest + 1) % Head::kParts;
    float* x = v.history[v.newest];
    fft.forward(block, x, x + kPadded);

    Sums& sums = sums_[tlsLane];
    if (v.direction < 0 || v.direction == direction) {
      multiply(v, head, direction, parts_, sums.steady, right);
    } else {
      multiply(v, head, v.direction, parts_, sums.from, right);
      multiply(v, head, direction, parts_, sums.to, right);
      sums.moving = true;
    }
    v.direction = direction;
  }

  // Adds what a voice's latest block gives to the two ears together, through the first part of
  // its filters, to `mono`: what a fold to mono would keep of it.
  void fold(const Head& head, int index, int direction, float mono[Head::kStride]) const {
    const Voice& v = voices_[size_t(index)];
    foldOne(head, v.history[v.newest], direction, mono);
  }

  // The same for a block that has no voice: `x` is its spectrum.
  static void foldOne(const Head& head, const float* x, int direction, float mono[Head::kStride]) {
    const float* l = head.spectrum(direction, 0, 0);
    const float* r = head.spectrum(direction, 0, 1);
    for (int k = 0; k < kPadded; ++k) {
      const float a = x[k], b = x[k + kPadded];
      const float re = l[k] + r[k], im = l[k + kPadded] + r[k + kPadded];
      mono[k] += a * re - b * im;
      mono[k + kPadded] += a * im + b * re;
    }
  }

  // Adds the voices to `spectrum`, which may already hold the field, and writes both ears.
  void finish(const RealFft& fft, float spectrum[2][Head::kStride], float* left, float* right) {
    float* out[2] = {left, right};
    // The other lanes' sums go into the first.
    Sums& all = sums_[0];
    for (int l = 1; l < lanes_; ++l) {
      const Sums& one = sums_[l];
      for (int ear = 0; ear < 2; ++ear)
        for (int k = 0; k < Head::kStride; ++k) {
          all.steady[ear][k] += one.steady[ear][k];
          all.from[ear][k] += one.from[ear][k];
          all.to[ear][k] += one.to[ear][k];
        }
      all.moving = all.moving || one.moving;
    }
    for (int ear = 0; ear < 2; ++ear) {
      float* sum = spectrum[ear];
      for (int k = 0; k < Head::kStride; ++k) sum[k] += all.steady[ear][k];
      float time[kFftSize];
      if (!all.moving) {
        fft.inverse(sum, sum + kPadded, time);
        std::copy(time + kBlock, time + kFftSize, out[ear]);
        continue;
      }
      float a[Head::kStride], b[Head::kStride], next[kFftSize];
      for (int k = 0; k < Head::kStride; ++k) {
        a[k] = sum[k] + all.from[ear][k];
        b[k] = sum[k] + all.to[ear][k];
      }
      fft.inverse(a, a + kPadded, time);
      fft.inverse(b, b + kPadded, next);
      for (int i = 0; i < kBlock; ++i) {
        const float t = float(i + 1) / kBlock;
        out[ear][i] = time[kBlock + i] + t * (next[kBlock + i] - time[kBlock + i]);
      }
    }
  }

 private:
  struct Voice {
    float history[Head::kParts][Head::kStride] = {};
    float last[kBlock] = {};
    int newest = 0;
    int direction = -1;   // where it was last block; -1 before its first
    int quiet = 0;        // silent blocks in a row
  };

  // What a lane's voices give each ear this block, as spectra.
  struct Sums {
    float steady[2][Head::kStride] = {}, from[2][Head::kStride] = {}, to[2][Head::kStride] = {};
    bool moving = false;
  };

  static void multiply(const Voice& v, const Head& head, int direction, int parts, float out[2][Head::kStride], float sign) {
    for (int part = 0; part < parts; ++part) {
      const float* __restrict x = v.history[(v.newest + Head::kParts - part) % Head::kParts];
      const float* __restrict l = head.spectrum(direction, part, 0);
      const float* __restrict r = head.spectrum(direction, part, 1);
      float* __restrict left = out[0];
      float* __restrict right = out[1];
      for (int k = 0; k < kPadded; ++k) {
        const float a = x[k], b = x[k + kPadded];
        left[k] += a * l[k] - b * l[k + kPadded];
        left[k + kPadded] += a * l[k + kPadded] + b * l[k];
        right[k] += sign * (a * r[k] - b * r[k + kPadded]);
        right[k + kPadded] += sign * (a * r[k + kPadded] + b * r[k]);
      }
    }
  }

  static constexpr float kSilent = 1e-12f;

  long skipped_[kLanes] = {};
  std::vector<Voice> voices_;
  std::vector<std::atomic<bool>> taken_;
  std::atomic<int> used_{0};
  int parts_ = Head::kParts;
  int lanes_ = 1;
  Sums sums_[kLanes];
};
