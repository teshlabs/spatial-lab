#pragma once
// A recorded movement: a few timed points in space joined by a smooth curve. Working in
// x, y, z means a sound passing behind the head never jumps from +180 to -180 degrees.
#include <algorithm>
#include <cmath>

struct PathPoint {
  float t;         // seconds into the song
  float x, y, z;   // metres: front, left, up
};

// A path that would come this close to the middle of the head goes round it instead, unless
// it has been told to go through.
constexpr float kRoundHead = 0.5f;

// Whether the straight line from a to b comes that close.
inline bool comesClose(const float a[3], const float b[3]) {
  const float d[3] = {b[0] - a[0], b[1] - a[1], b[2] - a[2]};
  const float length = d[0] * d[0] + d[1] * d[1] + d[2] * d[2];
  const float t = length > 0 ? std::clamp(-(a[0] * d[0] + a[1] * d[1] + a[2] * d[2]) / length, 0.f, 1.f) : 0.f;
  const float x = a[0] + t * d[0], y = a[1] + t * d[1], z = a[2] + t * d[2];
  return x * x + y * y + z * z < kRoundHead * kRoundHead;
}

// From a to b round the head: the direction turns at a steady rate while the distance goes
// evenly from one to the other. Two points on opposite sides go over the top.
inline void roundAt(const float a[3], const float b[3], float u, float out[3]) {
  const float ra = std::sqrt(a[0] * a[0] + a[1] * a[1] + a[2] * a[2]);
  const float rb = std::sqrt(b[0] * b[0] + b[1] * b[1] + b[2] * b[2]);
  float from[3] = {1, 0, 0}, to[3] = {1, 0, 0};
  for (int k = 0; k < 3; ++k) {
    if (ra > 0) from[k] = a[k] / ra;
    if (rb > 0) to[k] = b[k] / rb;
  }
  const float c = std::clamp(from[0] * to[0] + from[1] * to[1] + from[2] * to[2], -1.f, 1.f);
  // The direction at right angles to where it starts, in the plane it turns through.
  float side[3] = {to[0] - c * from[0], to[1] - c * from[1], to[2] - c * from[2]};
  if (c < -0.99999f) {
    const int axis = std::fabs(from[2]) < 0.99f ? 2 : 0;
    for (int k = 0; k < 3; ++k) side[k] = (k == axis ? 1.f : 0.f) - from[axis] * from[k];
  }
  const float length = std::sqrt(side[0] * side[0] + side[1] * side[1] + side[2] * side[2]);
  const float angle = length > 1e-6f ? std::acos(c) * u : 0.f;
  const float r = ra + (rb - ra) * u;
  for (int k = 0; k < 3; ++k) out[k] = r * (from[k] * std::cos(angle) + (angle > 0 ? side[k] / length : 0.f) * std::sin(angle));
}

// Cubic Hermite curve with each slope taken from the neighbouring points (Catmull-Rom,
// allowing for uneven times). Holds the first and last points outside the recording.
inline void pathAt(const PathPoint* p, int count, double seconds, bool through, float out[3]) {
  const float t = float(seconds);
  int i = 0;
  while (i + 1 < count && p[i + 1].t <= t) ++i;
  const PathPoint& a = p[i];
  const float values[3] = {a.x, a.y, a.z};
  if (i + 1 >= count || t <= a.t) {
    for (int k = 0; k < 3; ++k) out[k] = values[k];
    return;
  }
  const PathPoint& b = p[i + 1];
  const float end[3] = {b.x, b.y, b.z};
  if (!through && comesClose(values, end)) {
    roundAt(values, end, (t - a.t) / (b.t - a.t), out);
    return;
  }
  const PathPoint& before = p[i > 0 ? i - 1 : i];
  const PathPoint& after = p[i + 2 < count ? i + 2 : i + 1];
  const float span = b.t - a.t, u = (t - a.t) / span, u2 = u * u, u3 = u2 * u;
  auto axis = [&](float PathPoint::*v) {
    const float m0 = (b.*v - before.*v) / (b.t - before.t) * span;
    const float m1 = (after.*v - a.*v) / (after.t - a.t) * span;
    return (2 * u3 - 3 * u2 + 1) * (a.*v) + (u3 - 2 * u2 + u) * m0 + (-2 * u3 + 3 * u2) * (b.*v) + (u3 - u2) * m1;
  };
  out[0] = axis(&PathPoint::x);
  out[1] = axis(&PathPoint::y);
  out[2] = axis(&PathPoint::z);
}
