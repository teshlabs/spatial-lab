#pragma once
// Points in space heard through the head's own filters. A voice's input is transformed once per
// block and multiplied into shared output spectra: one for voices that stay where they are, one
// for the filters being left and one for the filters being moved to. The last two are turned
// into sound and cross-faded, so the whole pool needs four inverse FFTs however many move.
#include <algorithm>
#include <vector>
#include "convolver.h"
#include "head.h"

class VoicePool {
 public:
  // Voices that sounds take and give back, then those set aside for fixed points.
  static constexpr int kVoices = 256;
  static constexpr int kFixed = 32;   // virtual speakers, then an environment's directions

  VoicePool() : voices_(kVoices + kFixed) { reset(); }

  // The voice of fixed point `i`, which is always its own.
  static int fixed(int i) { return kVoices + i; }

  void reset() {
    for (auto& v : voices_) v = {};
    used_ = 0;
  }

  int used() const { return used_; }

  // How many blocks of each head filter are used: 2 for all 256 taps, 1 for the first 128,
  // which saves half the work of a moving voice.
  void setParts(int parts) { parts_ = std::min(Head::kParts, std::max(1, parts)); }

  // A free voice, or -1 when all are sounding.
  int take() {
    for (int i = 0; i < kVoices; ++i)
      if (!voices_[size_t(i)].used) {
        voices_[size_t(i)] = {};
        voices_[size_t(i)].used = true;
        ++used_;
        return i;
      }
    return -1;
  }

  void give(int index) {
    if (voices_[size_t(index)].used) --used_;
    voices_[size_t(index)].used = false;
  }

  void begin() {
    for (auto* sum : {&steady_, &from_, &to_})
      for (auto& ear : *sum) std::fill(ear, ear + Head::kStride, 0.f);
    moving_ = false;
  }

  // Empties a voice's history, so that it next starts from silence.
  void silence(int index) {
    const bool used = voices_[size_t(index)].used;
    voices_[size_t(index)] = {};
    voices_[size_t(index)].used = used;
  }

  // One block of one voice, heard from the measured direction `direction`.
  void add(const RealFft& fft, const Head& head, int index, const float* in, int direction) {
    Voice& v = voices_[size_t(index)];
    float block[kFftSize];
    std::copy(v.last, v.last + kBlock, block);
    std::copy(in, in + kBlock, block + kBlock);
    std::copy(in, in + kBlock, v.last);
    v.newest = (v.newest + 1) % Head::kParts;
    float* x = v.history[v.newest];
    fft.forward(block, x, x + kPadded);

    if (v.direction < 0 || v.direction == direction) {
      multiply(v, head, direction, parts_, steady_);
    } else {
      multiply(v, head, v.direction, parts_, from_);
      multiply(v, head, direction, parts_, to_);
      moving_ = true;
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
    for (int ear = 0; ear < 2; ++ear) {
      float* sum = spectrum[ear];
      for (int k = 0; k < Head::kStride; ++k) sum[k] += steady_[ear][k];
      float time[kFftSize];
      if (!moving_) {
        fft.inverse(sum, sum + kPadded, time);
        std::copy(time + kBlock, time + kFftSize, out[ear]);
        continue;
      }
      float a[Head::kStride], b[Head::kStride], next[kFftSize];
      for (int k = 0; k < Head::kStride; ++k) {
        a[k] = sum[k] + from_[ear][k];
        b[k] = sum[k] + to_[ear][k];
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
    bool used = false;
  };

  static void multiply(const Voice& v, const Head& head, int direction, int parts, float out[2][Head::kStride]) {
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
        right[k] += a * r[k] - b * r[k + kPadded];
        right[k + kPadded] += a * r[k + kPadded] + b * r[k];
      }
    }
  }

  std::vector<Voice> voices_;
  int used_ = 0;
  int parts_ = Head::kParts;
  bool moving_ = false;
  float steady_[2][Head::kStride] = {}, from_[2][Head::kStride] = {}, to_[2][Head::kStride] = {};
};
