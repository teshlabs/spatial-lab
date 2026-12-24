#pragma once
#include <algorithm>
#include <cmath>
#include "layout.h"

// The sound field decoded to the speakers of a layout, for exports. All-round decoding (Zotter
// and Frank, JAES 60, 2012): the field is sampled at many directions with max-rE weights, and
// each is panned to the speakers as a sound there would be.
namespace speakers {

constexpr int kChannels = SpeakerPanner::kChannels;

class Decoder {
 public:
  Decoder(const SpeakerPanner& panner, Layout layout) : panner_(panner) { set(layout); }

  // Allocates nothing; an export calls it before rendering.
  void set(Layout layout) {
    if (layout == layout_) return;
    layout_ = layout;
    const SpeakerPanner::Set& s = SpeakerPanner::set(layout);
    constexpr int kDirections = 480;
    // Max-rE weights for third order, by degree.
    constexpr float weight[4] = {1.f, 0.861f, 0.612f, 0.305f};
    std::fill(&matrix_[0][0], &matrix_[0][0] + kChannels * 16, 0.f);
    double energy = 0;
    float shares[SpeakerPanner::kSpeakers];
    // A spiral that covers the sphere evenly.
    auto spiral = [](int i, float& azimuth, float& elevation) {
      azimuth = std::remainder(float(i) * 2.39996323f, 2 * kPi);
      elevation = std::asin(1.f - (2.f * float(i) + 1.f) / kDirections);
    };
    for (int i = 0; i < kDirections; ++i) {
      float azimuth, elevation, g[16];
      spiral(i, azimuth, elevation);
      encode3(azimuth, elevation, g);
      panner_.speakers(layout, azimuth, elevation, shares);
      for (int c = 0; c < s.count; ++c) {
        if (s.point[c] < 0) continue;
        for (int h = 0; h < 16; ++h) {
          const int degree = h < 1 ? 0 : h < 4 ? 1 : h < 9 ? 2 : 3;
          matrix_[c][h] += shares[s.point[c]] * float(2 * degree + 1) * weight[degree] * g[h] / kDirections;
        }
      }
    }
    // Scaled so that, over all directions, a sound keeps its power.
    for (int i = 0; i < kDirections; ++i) {
      float azimuth, elevation, g[16];
      spiral(i, azimuth, elevation);
      encode3(azimuth, elevation, g);
      for (int c = 0; c < s.count; ++c) {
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
  const SpeakerPanner& panner_;
  Layout layout_ = Layout::Count;
  float matrix_[kChannels][16] = {};
};

}  // namespace speakers
