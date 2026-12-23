// Speaker layouts and recorded paths.
#include <algorithm>
#include "../space/layout.h"
#include "../space/path.h"
#include "check.h"

static double rad(double deg) { return deg * 3.141592653589793 / 180; }

static double difference(const float a[16], const float b[16]) {
  double worst = 0;
  for (int h = 0; h < 16; ++h) worst = std::max(worst, double(std::fabs(a[h] - b[h])));
  return worst;
}

int main() {
  const SpeakerPanner panner;
  float got[16], want[16];

  // A sound exactly at a speaker plays from that speaker alone.
  const struct { Layout layout; float az, el; } speakers[] = {
      {Layout::Surround51, 0, 0},    {Layout::Surround51, 110, 0},  {Layout::Surround51, -30, 0},
      {Layout::Surround71, 90, 0},   {Layout::Surround71, -135, 0}, {Layout::Immersive714, 45, 45},
      {Layout::Immersive714, -135, 45}, {Layout::Immersive714, 30, 0}};
  double worst = 0;
  for (const auto& s : speakers) {
    panner.encode(s.layout, float(rad(s.az)), float(rad(s.el)), got);
    encode3(float(rad(s.az)), float(rad(s.el)), want);
    worst = std::max(worst, difference(got, want));
  }
  near("a sound at a speaker is that speaker", worst, 0, 1e-5);

  // Halfway between two speakers, both get the same share at constant power.
  panner.encode(Layout::Surround71, float(rad(60)), 0, got);
  float a[16], b[16];
  encode3(float(rad(30)), 0, a);
  encode3(float(rad(90)), 0, b);
  for (int h = 0; h < 16; ++h) want[h] = float(std::sqrt(0.5) * (a[h] + b[h]));
  near("halfway is shared equally", difference(got, want), 0, 1e-5);

  // W is the sum of the speaker gains: between 1 and sqrt(n) for constant power.
  // Movement must never make it jump.
  double lowest = 10, highest = 0, step = 0;
  for (const Layout layout : {Layout::Surround51, Layout::Surround71, Layout::Immersive714})
    for (int el = -40; el <= 90; el += 5) {
      float previous[16];
      panner.encode(layout, float(rad(-180)), float(rad(el)), previous);
      for (int az = -1800; az <= 1800; ++az) {
        panner.encode(layout, float(rad(az / 10.0)), float(rad(el)), got);
        lowest = std::min(lowest, double(got[0]));
        highest = std::max(highest, double(got[0]));
        step = std::max(step, difference(got, previous));
        std::copy(got, got + 16, previous);
      }
    }
  expect(lowest > 0.99 && highest < 2.01, "every direction is covered");
  std::printf("      largest change in a tenth of a degree: %.4f\n", step);
  expect(step < 0.03, "no jumps as a sound moves");

  const PathPoint path[] = {{1, 1, 0, 0}, {2, 0, 1, 0}, {3, -1, 0, 0}, {5, 0, -1, 0}};
  float at[3];
  double miss = 0;
  for (const auto& p : path) {
    pathAt(path, 4, p.t, true, at);
    miss = std::max(miss, double(std::fabs(at[0] - p.x) + std::fabs(at[1] - p.y) + std::fabs(at[2] - p.z)));
  }
  near("the curve passes through every recorded point", miss, 0, 1e-6);
  pathAt(path, 4, 0, true, at);
  near("before the recording it waits at the start", at[0], 1, 0);
  pathAt(path, 4, 9, true, at);
  near("after it, it stays at the end", at[1], -1, 0);
  float previous[3];
  pathAt(path, 4, 1, true, previous);
  double jump = 0;
  for (double t = 1; t <= 5; t += 0.001) {
    pathAt(path, 4, t, true, at);
    jump = std::max(jump, std::hypot(double(at[0] - previous[0]), double(at[1] - previous[1])));
    std::copy(at, at + 3, previous);
  }
  expect(jump < 0.01, "and moves without jumps, passing behind the head");
  return result();
}
