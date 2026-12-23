#pragma once
#include <algorithm>
#include <cmath>
#include "encode.h"

// Speaker layouts heard through the sound field. A sound is shared between the nearest
// virtual speakers by vector base amplitude panning (Pulkki, JAES 45, 1997), and each
// speaker is a fixed point in the field. Angles are those of ITU-R BS.2051.
enum class Layout { Free, Surround51, Surround71, Immersive714 };

class SpeakerPanner {
 public:
  SpeakerPanner() {
    for (int i = 0; i < kPoints; ++i) {
      const Point& p = point(i);
      const float az = p.azimuth * kPi / 180, el = p.elevation * kPi / 180;
      vector_[i][0] = std::cos(az) * std::cos(el);
      vector_[i][1] = std::sin(az) * std::cos(el);
      vector_[i][2] = std::sin(el);
      encode3(az, el, field_[i]);
    }
  }

  // The virtual speakers of all the layouts together.
  static constexpr int kSpeakers = 13;
  static float speakerAzimuth(int i) { return point(i).azimuth * kPi / 180; }
  static float speakerElevation(int i) { return point(i).elevation * kPi / 180; }

  // The 16 field gains for a sound at this direction (radians) in this layout.
  void encode(Layout layout, float azimuth, float elevation, float out[16]) const {
    if (layout == Layout::Free) return encode3(azimuth, elevation, out);
    float share[kPoints] = {};
    shares(layout, azimuth, elevation, share);
    for (int h = 0; h < 16; ++h) out[h] = 0;
    for (int i = 0; i < kPoints; ++i)
      if (share[i] != 0)
        for (int h = 0; h < 16; ++h) out[h] += share[i] * field_[i][h];
  }

  // How much of a sound at this direction each speaker of the layout plays.
  void speakers(Layout layout, float azimuth, float elevation, float out[kSpeakers]) const {
    float share[kPoints] = {};
    shares(layout, azimuth, elevation, share);
    for (int i = 0; i < kSpeakers; ++i) out[i] = share[i];
  }

 private:
  void shares(Layout layout, float azimuth, float elevation, float share[]) const {
    if (layout == Layout::Immersive714) {
      pan3d(azimuth, std::max(0.f, elevation), share);
    } else {
      // Anticlockwise, so neighbours in the list are neighbours in the room.
      static const int round51[] = {0, 1, 7, 8, 6}, round71[] = {0, 1, 2, 3, 4, 5, 6};
      pan2d(layout == Layout::Surround51 ? round51 : round71, layout == Layout::Surround51 ? 5 : 7,
            azimuth, share);
    }
  }

  struct Point { float azimuth, elevation; };
  // 0-6: the 7.1 ring anticlockwise from the centre. 7, 8: the 5.1 surrounds.
  // 9-12: the height speakers. 13: a point overhead with no speaker.
  static constexpr int kPoints = 14, kOverhead = 13;
  static const Point& point(int i) {
    static const Point points[kPoints] = {{0, 0},    {30, 0},   {90, 0},    {135, 0},   {-135, 0},
                                          {-90, 0},  {-30, 0},  {110, 0},   {-110, 0},  {45, 45},
                                          {135, 45}, {-135, 45}, {-45, 45}, {0, 90}};
    return points[i];
  }

  // Between the two speakers either side of the azimuth, at constant power. Height is lost.
  void pan2d(const int* ring, int count, float azimuth, float share[]) const {
    const float x = std::cos(azimuth), y = std::sin(azimuth);
    for (int i = 0; i < count; ++i) {
      const float* a = vector_[ring[i]];
      const float* b = vector_[ring[(i + 1) % count]];
      const float det = a[0] * b[1] - a[1] * b[0];
      const float ga = (x * b[1] - y * b[0]) / det, gb = (a[0] * y - a[1] * x) / det;
      if (ga >= -1e-5f && gb >= -1e-5f) {
        const float norm = std::sqrt(ga * ga + gb * gb);
        share[ring[i]] = std::max(ga, 0.f) / norm;
        share[ring[(i + 1) % count]] = std::max(gb, 0.f) / norm;
        return;
      }
    }
  }

  void pan3d(float azimuth, float elevation, float share[]) const {
    // The faces between the ear-level ring, the four height speakers and the point overhead.
    static const int faces[][3] = {
        {0, 1, 9},   {0, 9, 12},  {0, 12, 6},  {1, 2, 9},   {2, 10, 9},  {2, 3, 10},
        {3, 4, 10},  {4, 11, 10}, {4, 5, 11},  {5, 12, 11}, {5, 6, 12},
        {9, 10, kOverhead}, {10, 11, kOverhead}, {11, 12, kOverhead}, {12, 9, kOverhead}};
    const float p[3] = {std::cos(azimuth) * std::cos(elevation),
                        std::sin(azimuth) * std::cos(elevation), std::sin(elevation)};
    const int* best = faces[0];
    float bestGain[3] = {0, 0, 0}, bestLow = -1e9f;
    for (const auto& f : faces) {
      const float *a = vector_[f[0]], *b = vector_[f[1]], *c = vector_[f[2]];
      const float det = triple(a, b, c);
      const float g[3] = {triple(p, b, c) / det, triple(a, p, c) / det, triple(a, b, p) / det};
      const float low = std::min(g[0], std::min(g[1], g[2]));
      if (low > bestLow) {
        bestLow = low;
        best = f;
        std::copy(g, g + 3, bestGain);
      }
    }
    float power = 0, overhead = 0;
    for (int i = 0; i < 3; ++i) {
      const float g = std::max(bestGain[i], 0.f);
      power += g * g;
      if (best[i] == kOverhead) overhead = g;
      else share[best[i]] = g;
    }
    // Nothing is overhead: its share is split among the four height speakers, keeping power.
    if (overhead > 0)
      for (int i = 9; i <= 12; ++i) share[i] = std::sqrt(share[i] * share[i] + overhead * overhead / 4);
    const float norm = std::sqrt(power);
    for (int i = 0; i < kPoints; ++i) share[i] /= norm;
  }

  static float triple(const float* a, const float* b, const float* c) {
    return a[0] * (b[1] * c[2] - b[2] * c[1]) - a[1] * (b[0] * c[2] - b[2] * c[0]) +
           a[2] * (b[0] * c[1] - b[1] * c[0]);
  }

  float vector_[kPoints][3], field_[kPoints][16];
};
