#pragma once
#include <algorithm>
#include <vector>
#include "../core/fft.h"

constexpr int kBlock = kFftSize / 2;   // 128 samples, one browser audio quantum
constexpr int kField = 16;             // third-order ambisonic channels
constexpr int kPadded = kBins + 3;     // whole groups of four, so the multiply fills SIMD registers

// Uniformly partitioned overlap-save convolution of a 16-channel field with one filter per
// channel and ear, in blocks of `Block` samples. It adds no delay. Both ears share the input
// spectra, so each input block is transformed once. It holds several sets of filters, so that a
// renderer or a tail length can be switched without moving memory about. All memory is taken in
// the constructor.
template <int Block, int Banks>
class PartitionedField {
 public:
  static constexpr int kSize = 2 * Block;
  static constexpr int kPad = Block + 4;   // Block + 1 bins, in whole groups of four
  static constexpr int kStride = 2 * kPad;
  using Transform = Fft<kSize>;

  explicit PartitionedField(int maxLength)
      : partitions_((maxLength + Block - 1) / Block),
        in_(size_t(partitions_) * kField * kStride, 0.f),
        filter_(size_t(Banks) * partitions_ * kField * 2 * kStride, 0.f),
        last_(size_t(kField) * Block, 0.f) {}

  // Call outside the audio callback: it transforms the whole filter.
  void setFilter(const Transform& fft, int bank, int channel, int ear, const float* taps, int length) {
    float block[kSize];
    for (int p = 0; p < partitions_; ++p) {
      std::fill(block, block + kSize, 0.f);
      const int start = p * Block;
      for (int i = 0; i < Block && start + i < length; ++i) block[i] = taps[start + i];
      float* f = filterAt(bank, p, channel, ear);
      fft.forward(block, f, f + kPad);
    }
  }

  int partitions() const { return partitions_; }

  void reset() {
    std::fill(in_.begin(), in_.end(), 0.f);
    std::fill(last_.begin(), last_.end(), 0.f);
    head_ = 0;
  }

  void push(const Transform& fft, const float field[kField][Block]) {
    head_ = (head_ + 1) % partitions_;
    float block[kSize];
    for (int c = 0; c < kField; ++c) {
      float* last = &last_[size_t(c) * Block];
      std::copy(last, last + Block, block);
      std::copy(field[c], field[c] + Block, block + Block);
      std::copy(field[c], field[c] + Block, last);
      float* x = inputAt(head_, c);
      fft.forward(block, x, x + kPad);
    }
  }

  // Adds the output spectrum of the first `count` partitions of one filter set for both ears;
  // `spectrum` holds the real then the imaginary part for the left and then the right. The
  // caller runs one inverse FFT per ear over the sum and keeps the second half of the result.
  void accumulate(int bank, float spectrum[2][kStride], int count) const {
    float* __restrict lr = spectrum[0];
    float* __restrict li = spectrum[0] + kPad;
    float* __restrict rr = spectrum[1];
    float* __restrict ri = spectrum[1] + kPad;
    for (int p = 0; p < std::min(count, partitions_); ++p) {
      const int slot = (head_ - p + partitions_) % partitions_;
      for (int c = 0; c < kField; ++c) {
        const float* __restrict x = inputAt(slot, c);
        const float* __restrict l = filterAt(bank, p, c, 0);
        const float* __restrict r = filterAt(bank, p, c, 1);
        // Both ears in one pass, so each input value is loaded once.
        for (int k = 0; k < kPad; ++k) {
          const float a = x[k], b = x[k + kPad];
          lr[k] += a * l[k] - b * l[k + kPad];
          li[k] += a * l[k + kPad] + b * l[k];
          rr[k] += a * r[k] - b * r[k + kPad];
          ri[k] += a * r[k + kPad] + b * r[k];
        }
      }
    }
  }

 private:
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

// In the engine's own blocks: the field renderer's set, the head renderer's, and the head
// renderer's with a shorter room.
using FieldConvolver = PartitionedField<kBlock, 3>;
