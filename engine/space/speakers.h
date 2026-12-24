#pragma once
#include <algorithm>
#include <cmath>
#include "layout.h"

// The sound field decoded to the 4+7+0 speakers of ITU-R BS.2051, in its order, for exports.
// All-round decoding (Zotter and Frank, JAES 60, 2012): the field is sampled at many directions
// with max-rE weights, and each is panned to the speakers as a sound there would be.
namespace speakers {

constexpr int kChannels = 12;
constexpr int kLfe = 3;
// Which of the panner's points each channel is, L R C LFE Lss Rss Lrs Rrs Ltf Rtf Ltb Rtb.
constexpr int kPoint[kChannels] = {1, 6, 0, -1, 2, 5, 3, 4, 9, 12, 10, 11};

class Decoder {
 public:
  explicit Decoder(const SpeakerPanner& panner) {
    constexpr int kDirections = 480;
    // Max-rE weights for third order, by degree.
    constexpr float weight[4] = {1.f, 0.861f, 0.612f, 0.305f};
    double energy = 0;
    float shares[SpeakerPanner::kSpeakers];
    for (int i = 0; i < kDirections; ++i) {
      // A spiral that covers the sphere evenly.
      const float z = 1.f - (2.f * float(i) + 1.f) / kDirections;
      const float azimuth = std::remainder(float(i) * 2.39996323f, 2 * kPi);
      const float elevation = std::asin(z);
      float g[16];
      encode3(azimuth, elevation, g);
      panner.speakers(Layout::Immersive714, azimuth, elevation, shares);
      for (int c = 0; c < kChannels; ++c) {
        if (kPoint[c] < 0) continue;
        for (int h = 0; h < 16; ++h) {
          const int degree = h < 1 ? 0 : h < 4 ? 1 : h < 9 ? 2 : 3;
          matrix_[c][h] += shares[kPoint[c]] * float(2 * degree + 1) * weight[degree] * g[h] / kDirections;
        }
      }
    }
    // Scaled so that, over all directions, a sound keeps its power.
    for (int i = 0; i < kDirections; ++i) {
      const float z = 1.f - (2.f * float(i) + 1.f) / kDirections;
      float g[16];
      encode3(std::remainder(float(i) * 2.39996323f, 2 * kPi), std::asin(z), g);
      for (int c = 0; c < kChannels; ++c) {
        float v = 0;
        for (int h = 0; h < 16; ++h) v += matrix_[c][h] * g[h];
        energy += double(v) * v;
      }
    }
    const float scale = float(1.0 / std::sqrt(energy / kDirections));
    for (auto& row : matrix_)
      for (float& v : row) v *= scale;
  }

  float at(int channel, int harmonic) const { return matrix_[channel][harmonic]; }

 private:
  float matrix_[kChannels][16] = {};
};

}  // namespace speakers
