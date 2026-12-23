#pragma once
#include <algorithm>
#include <memory>
#include "../../core/fft.h"

// A loaded room: one signal convolved with an impulse response of up to four channels. The
// first 2048 samples are done in blocks of 128, which adds no delay, and the rest in blocks of
// 1024, a block ahead of when it is heard, with the work spread over the eight quanta between.
// All memory is taken in the constructor and none is touched until a room is loaded.
class LoadedRoom {
 public:
  static constexpr int kBlockSize = 128, kChunk = 1024, kChannels = 4;
  static constexpr int kMax = 6 * 48000;
  static constexpr int kHead = 2 * kChunk;

  LoadedRoom()
      : headIn_(new float[kHeadParts * kHeadStride]),
        headFilter_(new float[kHeadParts * kChannels * kHeadStride]),
        tailIn_(new float[kTailParts * kTailStride]),
        tailFilter_(new float[kTailParts * kChannels * kTailStride]) {}

  // Starts loading a room of so many frames. It is silent until every part has been taken.
  int begin(int frames, int channels) {
    frames_ = std::max(0, std::min(frames, kMax));
    channels_ = channels == 1 || channels == 2 || channels == 4 ? channels : 0;
    if (!channels_) frames_ = 0;
    tail_ = std::max(0, frames_ - kHead + kChunk - 1) / kChunk;
    taken_ = 0;
    reset();
    return parts();
  }
  void drop() { begin(0, 0); }

  int parts() const { return frames_ ? kHeadParts + tail_ : 0; }
  int partStart(int part) const { return part < kHeadParts ? part * kBlockSize : kHead + (part - kHeadParts) * kChunk; }
  static int partLength(int part) { return part < kHeadParts ? kBlockSize : kChunk; }
  /** Where a part's samples are put before it is taken: each channel `kChunk` after the last. */
  float* staging() { return staging_; }

  // Transforms one part. Parts are taken in order, a few to a quantum.
  void take(int part) {
    if (part != taken_ || part >= parts()) return;
    const int length = partLength(part), have = std::max(0, std::min(length, frames_ - partStart(part)));
    for (int c = 0; c < channels_; ++c) {
      float block[2 * kChunk] = {};
      std::copy(staging_ + c * kChunk, staging_ + c * kChunk + have, block);
      if (part < kHeadParts) {
        float* f = headFilter(part, c);
        headFft_.forward(block, f, f + kHeadPad);
      } else {
        float* f = tailFilter(part - kHeadParts, c);
        tailFft_.forward(block, f, f + kTailPad);
      }
    }
    ++taken_;
  }

  bool loaded() const { return frames_ > 0 && taken_ == parts(); }
  int frames() const { return frames_; }
  int channels() const { return channels_; }

  // Forgets what it has heard. The histories are not cleared, only no longer read.
  void reset() {
    headAge_ = tailAge_ = 0;
    headAt_ = tailAt_ = 0;
    quantum_ = 0;
    collect_ = playing_ = 0;
    std::fill(last_, last_ + kBlockSize, 0.f);
    std::fill(&chunk_[0][0], &chunk_[0][0] + 2 * kChunk, 0.f);
    std::fill(&out_[0][0][0], &out_[0][0][0] + 2 * kChannels * kChunk, 0.f);
  }

  // Takes a block and writes each channel of the room's answer to it.
  void process(const float* in, float out[kChannels][kBlockSize]) {
    if (!loaded()) {
      for (int c = 0; c < kChannels; ++c) std::fill(out[c], out[c] + kBlockSize, 0.f);
      return;
    }
    head(in, out);
    if (tail_) tail(in, out);
  }

 private:
  static constexpr int kHeadParts = kHead / kBlockSize;
  static constexpr int kTailParts = (kMax - kHead + kChunk - 1) / kChunk;
  static constexpr int kQuanta = kChunk / kBlockSize;
  static constexpr int kHeadPad = kBlockSize + 4, kHeadStride = 2 * kHeadPad;
  static constexpr int kTailPad = kChunk + 4, kTailStride = 2 * kTailPad;

  float* headFilter(int part, int c) { return &headFilter_[(part * kChannels + c) * kHeadStride]; }
  float* tailFilter(int part, int c) { return &tailFilter_[(size_t(part) * kChannels + c) * kTailStride]; }

  template <int Pad>
  static void multiply(const float* __restrict x, const float* __restrict h, float* __restrict sum) {
    for (int k = 0; k < Pad; ++k) {
      const float a = x[k], b = x[k + Pad];
      sum[k] += a * h[k] - b * h[k + Pad];
      sum[k + Pad] += a * h[k + Pad] + b * h[k];
    }
  }

  void head(const float* in, float out[kChannels][kBlockSize]) {
    float block[2 * kBlockSize];
    std::copy(last_, last_ + kBlockSize, block);
    std::copy(in, in + kBlockSize, block + kBlockSize);
    std::copy(in, in + kBlockSize, last_);
    headAt_ = (headAt_ + 1) % kHeadParts;
    float* x = &headIn_[headAt_ * kHeadStride];
    headFft_.forward(block, x, x + kHeadPad);
    headAge_ = std::min(headAge_ + 1, kHeadParts);
    for (int c = 0; c < channels_; ++c) {
      float sum[kHeadStride] = {};
      for (int p = 0; p < headAge_; ++p)
        multiply<kHeadPad>(&headIn_[((headAt_ - p + kHeadParts) % kHeadParts) * kHeadStride], headFilter(p, c), sum);
      float time[2 * kBlockSize];
      headFft_.inverse(sum, sum + kHeadPad, time);
      std::copy(time + kBlockSize, time + 2 * kBlockSize, out[c]);
    }
    for (int c = channels_; c < kChannels; ++c) std::fill(out[c], out[c] + kBlockSize, 0.f);
  }

  // While one chunk comes in, the one after it is worked out from those before.
  void tail(const float* in, float out[kChannels][kBlockSize]) {
    if (quantum_ == 0) {
      // The chunk just finished, after the one before it, which is about to be written over.
      float block[2 * kChunk];
      std::copy(chunk_[collect_], chunk_[collect_] + kChunk, block);
      std::copy(chunk_[collect_ ^ 1], chunk_[collect_ ^ 1] + kChunk, block + kChunk);
      tailAt_ = (tailAt_ + 1) % kTailParts;
      float* x = &tailIn_[size_t(tailAt_) * kTailStride];
      tailFft_.forward(block, x, x + kTailPad);
      tailAge_ = std::min(tailAge_ + 1, kTailParts);
      std::fill(&sum_[0][0], &sum_[0][0] + kChannels * kTailStride, 0.f);
    }
    std::copy(in, in + kBlockSize, chunk_[collect_] + quantum_ * kBlockSize);
    const int count = std::min(tail_, tailAge_);
    for (int p = count * quantum_ / kQuanta; p < count * (quantum_ + 1) / kQuanta; ++p) {
      const float* x = &tailIn_[size_t((tailAt_ - p + kTailParts) % kTailParts) * kTailStride];
      for (int c = 0; c < channels_; ++c) multiply<kTailPad>(x, tailFilter(p, c), sum_[c]);
    }
    for (int c = 0; c < channels_; ++c)
      for (int i = 0; i < kBlockSize; ++i) out[c][i] += out_[playing_][c][quantum_ * kBlockSize + i];
    if (++quantum_ == kQuanta) {
      float time[2 * kChunk];
      for (int c = 0; c < channels_; ++c) {
        tailFft_.inverse(sum_[c], sum_[c] + kTailPad, time);
        std::copy(time + kChunk, time + 2 * kChunk, out_[playing_ ^ 1][c]);
      }
      playing_ ^= 1;
      collect_ ^= 1;
      quantum_ = 0;
    }
  }

  Fft<2 * kBlockSize> headFft_;
  Fft<2 * kChunk> tailFft_;
  std::unique_ptr<float[]> headIn_, headFilter_, tailIn_, tailFilter_;
  float staging_[kChannels * kChunk];
  float last_[kBlockSize] = {}, chunk_[2][kChunk] = {};
  float sum_[kChannels][kTailStride] = {}, out_[2][kChannels][kChunk] = {};
  int frames_ = 0, channels_ = 0, tail_ = 0, taken_ = 0;
  int headAge_ = 0, headAt_ = 0, tailAge_ = 0, tailAt_ = 0, quantum_ = 0, collect_ = 0, playing_ = 0;
};
