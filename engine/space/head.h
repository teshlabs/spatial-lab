#pragma once
// One head's filters for every measured direction, kept as spectra ready to multiply.
#include <algorithm>
#include <cstdint>
#include <vector>
#include "../core/math.h"
#include "convolver.h"

class Head {
 public:
  static constexpr int kTaps = 256;
  static constexpr int kParts = kTaps / kBlock;
  static constexpr int kStride = 2 * kPadded;   // real parts, then imaginary parts
  // No direction is further than 2.6 degrees from a measured one, so the nearest is always
  // among those whose height differs by less than this.
  static constexpr float kReach = 0.06f;

  bool loaded() const { return count_ > 0; }

  // `directions` holds x (front), y (left), z (up) for each; `taps` holds, for each, 256 samples
  // for the left ear and 256 for the right. Takes memory, so never call it from the audio thread.
  void load(const RealFft& fft, const float* directions, int count, const int16_t* taps, float scale) {
    count_ = count;
    std::vector<int> order(static_cast<size_t>(count));
    for (int i = 0; i < count; ++i) order[size_t(i)] = i;
    std::stable_sort(order.begin(), order.end(),
                     [&](int a, int b) { return directions[3 * a + 2] < directions[3 * b + 2]; });
    directions_.assign(size_t(count) * 3, 0.f);
    spectra_.assign(size_t(count) * kParts * 2 * kStride, 0.f);
    for (int d = 0; d < count; ++d) {
      const int from = order[size_t(d)];
      for (int k = 0; k < 3; ++k) directions_[size_t(d) * 3 + k] = directions[from * 3 + k];
      for (int ear = 0; ear < 2; ++ear)
        for (int part = 0; part < kParts; ++part) {
          float block[kFftSize] = {};
          const int16_t* source = taps + (size_t(from) * 2 + ear) * kTaps + part * kBlock;
          for (int i = 0; i < kBlock; ++i) block[i] = float(source[i]) * scale;
          float* out = at(d, part, ear);
          fft.forward(block, out, out + kPadded);
        }
    }
  }

  // Scales every filter, to set the level of the head.
  void scale(float gain) {
    for (float& v : spectra_) v *= gain;
  }

  // The measured direction closest to the unit vector (x, y, z).
  int nearest(float x, float y, float z) const {
    // The first direction high enough to matter, found by halving.
    int low = 0, high = count_;
    while (low < high) {
      const int mid = (low + high) / 2;
      if (directions_[size_t(mid) * 3 + 2] < z - kReach) low = mid + 1;
      else high = mid;
    }
    int best = std::min(low, count_ - 1);
    float closest = -2;
    for (int d = low; d < count_ && directions_[size_t(d) * 3 + 2] <= z + kReach; ++d) {
      const float* v = &directions_[size_t(d) * 3];
      const float along = v[0] * x + v[1] * y + v[2] * z;
      if (along > closest) {
        closest = along;
        best = d;
      }
    }
    return best;
  }

  const float* direction(int d) const { return &directions_[size_t(d) * 3]; }
  const float* spectrum(int d, int part, int ear) const {
    return &spectra_[((size_t(d) * kParts + part) * 2 + ear) * kStride];
  }

 private:
  float* at(int d, int part, int ear) { return &spectra_[((size_t(d) * kParts + part) * 2 + ear) * kStride]; }

  int count_ = 0;
  std::vector<float> directions_, spectra_;
};
