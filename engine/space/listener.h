#pragma once
#include <cmath>

// Which way the listener's head is turned, so that sounds and speakers stay where they are in
// the room. Angles are in radians: yaw positive to the left, pitch positive looking up, roll
// positive with the right ear down. Axes are x ahead, y left, z up, as everywhere in the engine.
struct Listener {
  float yaw = 0, pitch = 0, roll = 0;

  bool straight() const { return yaw == 0 && pitch == 0 && roll == 0; }

  // A direction in the room as the turned head has it.
  void seen(float& x, float& y, float& z) const {
    const float cy = std::cos(yaw), sy = std::sin(yaw);
    const float ahead = x * cy + y * sy, left = -x * sy + y * cy;
    const float cp = std::cos(pitch), sp = std::sin(pitch);
    const float front = ahead * cp + z * sp, up = -ahead * sp + z * cp;
    const float cr = std::cos(roll), sr = std::sin(roll);
    x = front;
    y = left * cr + up * sr;
    z = -left * sr + up * cr;
  }

  // Turns a third-order field (ACN order) by the yaw alone, which is most of what a head does.
  // `turn` is the yaw at the first sample and `end` the yaw at the last, so a moving head does
  // not click.
  template <int Frames>
  static void turnField(float (&field)[16][Frames], float turn, float end) {
    for (int degree = 1; degree <= 3; ++degree)
      for (int m = 1; m <= degree; ++m) {
        float* cosine = field[degree * (degree + 1) + m];
        float* sine = field[degree * (degree + 1) - m];
        const float c0 = std::cos(float(m) * turn), s0 = std::sin(float(m) * turn);
        const float c1 = std::cos(float(m) * end), s1 = std::sin(float(m) * end);
        for (int i = 0; i < Frames; ++i) {
          const float t = float(i + 1) / float(Frames);
          const float c = c0 + (c1 - c0) * t, s = s0 + (s1 - s0) * t;
          const float a = cosine[i], b = sine[i];
          cosine[i] = a * c + b * s;
          sine[i] = b * c - a * s;
        }
      }
  }
};
