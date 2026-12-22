#pragma once
#include <algorithm>
#include <vector>
#include "../core/fft.h"

constexpr int kBlock = kFftSize / 2;   // 128 samples, one browser audio quantum
constexpr int kField = 16;             // third-order ambisonic channels

// Uniformly partitioned overlap-save convolution of a 16-channel field with one filter per
// channel and ear. It adds no delay. Both ears share the input spectra, so each input block
// is transformed once. All memory is taken in the constructor.
class FieldConvolver {
 public:
  explicit FieldConvolver(int maxLength)
      : partitions_((maxLength + kBlock - 1) / kBlock),
        in_(size_t(partitions_) * kField * kStride, 0.f),
        filter_(size_t(partitions_) * kField * 2 * kStride, 0.f),
        last_(size_t(kField) * kBlock, 0.f) {}

  // Call outside the audio callback: it transforms the whole filter.
  void setFilter(const RealFft& fft, int channel, int ear, const float* taps, int length) {
    float block[kFftSize];
    for (int p = 0; p < partitions_; ++p) {
      std::fill(block, block + kFftSize, 0.f);
      const int start = p * kBlock;
      for (int i = 0; i < kBlock && start + i < length; ++i) block[i] = taps[start + i];
      float* f = filterAt(p, channel, ear);
      fft.forward(block, f, f + kBins);
    }
  }

  int partitions() const { return partitions_; }

  void reset() {
    std::fill(in_.begin(), in_.end(), 0.f);
    std::fill(last_.begin(), last_.end(), 0.f);
    head_ = 0;
  }

  void push(const RealFft& fft, const float field[kField][kBlock]) {
    head_ = (head_ + 1) % partitions_;
    float block[kFftSize];
    for (int c = 0; c < kField; ++c) {
      float* last = &last_[size_t(c) * kBlock];
      std::copy(last, last + kBlock, block);
      std::copy(field[c], field[c] + kBlock, block + kBlock);
      std::copy(field[c], field[c] + kBlock, last);
      float* x = inputAt(head_, c);
      fft.forward(block, x, x + kBins);
    }
  }

  // Adds this filter set's output spectrum for one ear. The caller runs one inverse FFT
  // over the sum and keeps the second half of the result.
  void accumulate(int ear, float* re, float* im) const {
    for (int p = 0; p < partitions_; ++p) {
      const int slot = (head_ - p + partitions_) % partitions_;
      for (int c = 0; c < kField; ++c) {
        const float* __restrict x = inputAt(slot, c);
        const float* __restrict f = filterAt(p, c, ear);
        for (int k = 0; k < kBins; ++k) {
          re[k] += x[k] * f[k] - x[k + kBins] * f[k + kBins];
          im[k] += x[k] * f[k + kBins] + x[k + kBins] * f[k];
        }
      }
    }
  }

 private:
  static constexpr int kStride = 2 * kBins;
  float* inputAt(int slot, int c) { return &in_[(size_t(slot) * kField + c) * kStride]; }
  const float* inputAt(int slot, int c) const { return &in_[(size_t(slot) * kField + c) * kStride]; }
  float* filterAt(int p, int c, int ear) { return &filter_[((size_t(p) * kField + c) * 2 + ear) * kStride]; }
  const float* filterAt(int p, int c, int ear) const { return &filter_[((size_t(p) * kField + c) * 2 + ear) * kStride]; }

  int partitions_;
  int head_ = 0;
  std::vector<float> in_, filter_, last_;
};
