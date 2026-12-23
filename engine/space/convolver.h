#pragma once
#include <algorithm>
#include <vector>
#include "../core/fft.h"

constexpr int kBlock = kFftSize / 2;   // 128 samples, one browser audio quantum
constexpr int kField = 16;             // third-order ambisonic channels
constexpr int kPadded = kBins + 3;     // whole groups of four, so the multiply fills SIMD registers

// Uniformly partitioned overlap-save convolution of a 16-channel field with one filter per
// channel and ear. It adds no delay. Both ears share the input spectra, so each input block
// is transformed once. It holds two sets of filters, so a renderer can be switched without
// moving memory about. All memory is taken in the constructor.
class FieldConvolver {
 public:
  static constexpr int kBanks = 2;

  explicit FieldConvolver(int maxLength)
      : partitions_((maxLength + kBlock - 1) / kBlock),
        in_(size_t(partitions_) * kField * kStride, 0.f),
        filter_(size_t(kBanks) * partitions_ * kField * 2 * kStride, 0.f),
        last_(size_t(kField) * kBlock, 0.f) {}

  // Call outside the audio callback: it transforms the whole filter.
  void setFilter(const RealFft& fft, int bank, int channel, int ear, const float* taps, int length) {
    float block[kFftSize];
    for (int p = 0; p < partitions_; ++p) {
      std::fill(block, block + kFftSize, 0.f);
      const int start = p * kBlock;
      for (int i = 0; i < kBlock && start + i < length; ++i) block[i] = taps[start + i];
      float* f = filterAt(bank, p, channel, ear);
      fft.forward(block, f, f + kPadded);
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
      fft.forward(block, x, x + kPadded);
    }
  }

  // Adds this filter set's output spectrum for both ears; `spectrum` holds the real then the
  // imaginary part for the left and then the right. The caller runs one inverse FFT per ear
  // over the sum and keeps the second half of the result.
  void accumulate(int bank, float spectrum[2][2 * kPadded]) const {
    float* __restrict lr = spectrum[0];
    float* __restrict li = spectrum[0] + kPadded;
    float* __restrict rr = spectrum[1];
    float* __restrict ri = spectrum[1] + kPadded;
    for (int p = 0; p < partitions_; ++p) {
      const int slot = (head_ - p + partitions_) % partitions_;
      for (int c = 0; c < kField; ++c) {
        const float* __restrict x = inputAt(slot, c);
        const float* __restrict l = filterAt(bank, p, c, 0);
        const float* __restrict r = filterAt(bank, p, c, 1);
        // Both ears in one pass, so each input value is loaded once.
        for (int k = 0; k < kPadded; ++k) {
          const float a = x[k], b = x[k + kPadded];
          lr[k] += a * l[k] - b * l[k + kPadded];
          li[k] += a * l[k + kPadded] + b * l[k];
          rr[k] += a * r[k] - b * r[k + kPadded];
          ri[k] += a * r[k + kPadded] + b * r[k];
        }
      }
    }
  }

 private:
  static constexpr int kStride = 2 * kPadded;
  float* inputAt(int slot, int c) { return &in_[(size_t(slot) * kField + c) * kStride]; }
  const float* inputAt(int slot, int c) const { return &in_[(size_t(slot) * kField + c) * kStride]; }
  size_t filterIndex(int bank, int p, int c, int ear) const {
    return (((size_t(bank) * partitions_ + p) * kField + c) * 2 + ear) * kStride;
  }
  float* filterAt(int bank, int p, int c, int ear) { return &filter_[filterIndex(bank, p, c, ear)]; }
  const float* filterAt(int bank, int p, int c, int ear) const { return &filter_[filterIndex(bank, p, c, ear)]; }

  int partitions_;
  int head_ = 0;
  std::vector<float> in_, filter_, last_;
};
