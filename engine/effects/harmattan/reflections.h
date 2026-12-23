#pragma once
#include <algorithm>
#include <cmath>
#include "../../core/delay.h"
#include "../../core/math.h"
#include "../../space/convolver.h"

// The first reflections of a sound off the six sides of a box round the listener: each is the
// sound again, later and quieter, from where its mirror image stands. They are shared among
// fourteen fixed directions, which the whole mix turns into the field once.
namespace harmattan {

constexpr int kImages = 6;
constexpr int kDirections = 14;
constexpr int kEchoSize = 1 << 14;   // a third of a second, past the far wall of the largest box

// The faces and corners of a cube, ahead, left and up being positive.
inline const float* direction(int k) {
  constexpr float c = 0.57735027f;
  static constexpr float kAll[kDirections][3] = {
      {1, 0, 0},  {-1, 0, 0},  {0, 1, 0},   {0, -1, 0},  {0, 0, 1},    {0, 0, -1}, {c, c, c},
      {c, -c, c}, {-c, c, c},  {-c, -c, c}, {c, c, -c},  {c, -c, -c},  {-c, c, -c}, {-c, -c, -c}};
  return kAll[k];
}

// How much of a sound from the unit vector `u` each direction plays: the three nearest, fading
// to nothing as they stop being among them, with the power kept.
inline void share(const float u[3], float g[kDirections]) {
  float dot[kDirections], best[4] = {-2, -2, -2, -2};
  for (int k = 0; k < kDirections; ++k) {
    const float* d = direction(k);
    dot[k] = u[0] * d[0] + u[1] * d[1] + u[2] * d[2];
    float v = dot[k];
    for (float& b : best)
      if (v > b) std::swap(v, b);
  }
  float power = 0;
  for (int k = 0; k < kDirections; ++k) {
    g[k] = std::max(0.f, dot[k] - best[3]);
    power += g[k] * g[k];
  }
  const float scale = power > 0 ? 1 / std::sqrt(power) : 0.f;
  for (int k = 0; k < kDirections; ++k) g[k] *= scale;
}

// One sound's reflections into one room.
class Reflector {
 public:
  void clear() { fresh_ = true; }

  // Whether anything would still be heard from it at level 0.
  bool sounding() const { return !fresh_; }

  // Adds the block that `line` was last fed with into the buses. The box has half sizes `half`
  // and its middle `ahead` metres in front of the listener, and the sound is at `position`.
  void run(const DelayLine<kEchoSize>& line, const float position[3], const float half[3], float ahead, float level,
           float bus[kDirections][kBlock]) {
    if (level == 0 && fresh_) return;
    const float middle[3] = {ahead, 0, 0};
    float at[3];
    for (int i = 0; i < 3; ++i) at[i] = std::min(middle[i] + half[i], std::max(middle[i] - half[i], position[i]));
    const float direct = std::sqrt(at[0] * at[0] + at[1] * at[1] + at[2] * at[2]);
    for (int image = 0; image < kImages; ++image) {
      const int axis = image / 2;
      float mirrored[3] = {at[0], at[1], at[2]};
      mirrored[axis] = 2 * (middle[axis] + (image & 1 ? -half[axis] : half[axis])) - at[axis];
      const float far = std::sqrt(mirrored[0] * mirrored[0] + mirrored[1] * mirrored[1] + mirrored[2] * mirrored[2]);
      const int delay = std::min(kEchoSize - 2 * kBlock, std::max(1, int((far - direct) * (48000.f / 343))));
      // Each wall keeps most of the sound, and the longer way takes the rest.
      const float gain = level * 0.75f * std::max(1.f, direct) / std::max(1.f, far);
      float to[kDirections];
      const float u[3] = {mirrored[0] / std::max(far, 1e-3f), mirrored[1] / std::max(far, 1e-3f),
                          mirrored[2] / std::max(far, 1e-3f)};
      share(u, to);
      for (float& g : to) g *= gain;
      const int old = fresh_ ? delay : delay_[image];
      float tap[kBlock];
      // A delay that has changed is faded to, which does not bend the pitch.
      for (int i = 0; i < kBlock; ++i) {
        const int back = kBlock - 1 - i;
        const float now = line.read(back + delay);
        tap[i] = old == delay ? now : line.read(back + old) + float(i + 1) / kBlock * (now - line.read(back + old));
      }
      for (int k = 0; k < kDirections; ++k) {
        float& from = gain_[image][k];
        if (fresh_) from = to[k];
        if (from == 0 && to[k] == 0) continue;
        const float step = (to[k] - from) / kBlock;
        for (int i = 0; i < kBlock; ++i) bus[k][i] += tap[i] * (from + step * float(i + 1));
        from = to[k];
      }
      delay_[image] = delay;
    }
    fresh_ = level == 0;
  }

 private:
  int delay_[kImages] = {};
  float gain_[kImages][kDirections] = {};
  bool fresh_ = true;
};

}  // namespace harmattan
