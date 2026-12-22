#pragma once
// A recorded movement: a few timed points in space joined by a smooth curve. Working in
// x, y, z means a sound passing behind the head never jumps from +180 to -180 degrees.

struct PathPoint {
  float t;         // seconds into the song
  float x, y, z;   // metres: front, left, up
};

// Cubic Hermite curve with each slope taken from the neighbouring points (Catmull-Rom,
// allowing for uneven times). Holds the first and last points outside the recording.
inline void pathAt(const PathPoint* p, int count, double seconds, float out[3]) {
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
