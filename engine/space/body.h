#pragma once
// What a sound does as a thing in space: which way it faces, and how a head hears it from closer
// than the distance its filters were measured at.
#include <algorithm>
#include <cmath>
#include <complex>

namespace body {

constexpr float kPiF = 3.14159265358979f;

// The level a directional sound has behind itself, -12 dB, and where its treble ends there.
constexpr float kBackGain = 0.25f;
constexpr float kBackCutoff = 4000;

// 0 inside the opening, 1 straight behind the sound, smooth between. `off` is the angle between
// where the sound faces and the listener, `opening` the full angle of its cone, both in radians.
inline float turnedAway(float off, float opening) {
  const float edge = opening / 2;
  if (off <= edge || edge >= kPiF) return 0;
  const float t = std::min(1.f, (off - edge) / (kPiF - edge));
  return 0.5f - 0.5f * std::cos(kPiF * t);
}

inline float facingGain(float off, float opening) { return 1 + (kBackGain - 1) * turnedAway(off, opening); }

// What the room hears, against a sound that radiates everywhere alike: the root of the mean power
// over the whole sphere.
inline float radiated(float opening) {
  constexpr int kSteps = 180;
  float sum = 0, weight = 0;
  for (int i = 0; i < kSteps; ++i) {
    const float angle = kPiF * (float(i) + 0.5f) / kSteps;
    const float g = facingGain(angle, opening);
    sum += g * g * std::sin(angle);
    weight += std::sin(angle);
  }
  return std::sqrt(sum / weight);
}

// ---- close to the head ----

constexpr double kHeadRadius = 0.0875;   // metres
constexpr double kSound = 343;           // metres a second
// Beyond this the head's filters are used as they are.
constexpr float kNearField = 1.0f;
constexpr float kNearest = 0.2f;
// The two frequencies the correction is fitted at, and the corner of the shelf between them.
constexpr double kLowHz = 100, kHighHz = 6000;
constexpr double kCornerHz = 1500;

// The pressure on a rigid sphere from a point source, against the free field at its centre
// (Duda and Martens, "Range dependence of the response of a spherical head model", 1998).
// `rho` is the distance over the head's radius, `angle` from the source to the ear.
inline double sphere(double rho, double angle, double hz) {
  using C = std::complex<double>;
  const double mu = 2 * 3.14159265358979323846 * hz * kHeadRadius / kSound;
  const double x = std::cos(angle);
  const int terms = std::max(60, int(mu) + 40);
  // Spherical Hankel functions at mu and at mu * rho, by their recurrence.
  const auto first = [](double z) { return C(0, -1) * std::exp(C(0, z)) / z; };
  const auto second = [](double z) { return -std::exp(C(0, z)) * (z + C(0, 1)) / (z * z); };
  C a0 = first(mu), a1 = second(mu), r0 = first(mu * rho), r1 = second(mu * rho);
  double p0 = 1, p1 = x;
  C sum = r0 / (-a1);   // h'_0 = -h_1
  for (int m = 1; m <= terms; ++m) {
    const C derivative = a0 - double(m + 1) / mu * a1;
    sum += double(2 * m + 1) * p1 * r1 / derivative;
    const C a2 = double(2 * m + 1) / mu * a1 - a0;
    const C r2 = double(2 * m + 1) / (mu * rho) * r1 - r0;
    a0 = a1, a1 = a2, r0 = r1, r1 = r2;
    const double p2 = (double(2 * m + 1) * x * p1 - m * p0) / (m + 1);
    p0 = p1, p1 = p2;
  }
  return std::abs(sum) * rho / mu;
}

// The correction as a gain at low and at high frequencies for one ear, against the same
// direction at kNearField, from a table worked out once.
class NearHead {
 public:
  static constexpr int kDistances = 9;
  static constexpr int kAngles = 19;   // every 10 degrees from the ear

  NearHead() {
    for (int d = 0; d < kDistances; ++d)
      for (int a = 0; a < kAngles; ++a) {
        const double angle = a * 3.14159265358979323846 / (kAngles - 1);
        const double hz[2] = {kLowHz, kHighHz};
        for (int f = 0; f < 2; ++f)
          table_[d][a][f] = float(sphere(at(d) / kHeadRadius, angle, hz[f]) / sphere(kNearField / kHeadRadius, angle, hz[f]));
      }
  }

  void gains(float distance, float angle, float& low, float& high) const {
    const float r = std::min(kNearField, std::max(kNearest, distance));
    int d = 0;
    while (d < kDistances - 2 && r > at(d + 1)) ++d;
    const float u = (r - at(d)) / (at(d + 1) - at(d));
    const float place = std::min(float(kAngles - 1), std::max(0.f, angle * (kAngles - 1) / kPiF));
    const int a = std::min(kAngles - 2, int(place));
    const float v = place - float(a);
    const auto mix = [&](int f) {
      const float near = table_[d][a][f] + v * (table_[d][a + 1][f] - table_[d][a][f]);
      const float far = table_[d + 1][a][f] + v * (table_[d + 1][a + 1][f] - table_[d + 1][a][f]);
      return near + u * (far - near);
    };
    low = mix(0);
    high = mix(1);
  }

 private:
  static float at(int d) {
    constexpr float distances[kDistances] = {0.2f, 0.25f, 0.3f, 0.4f, 0.5f, 0.6f, 0.7f, 0.85f, kNearField};
    return distances[d];
  }

  float table_[kDistances][kAngles][2] = {};
};

}  // namespace body
