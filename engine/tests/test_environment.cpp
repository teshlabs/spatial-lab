// Environments: where the reflections fall, and how the tail decays.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <memory>
#include <vector>
#include "../space/environment.h"
#include "check.h"

using namespace environment;

// The seconds a response takes to fall by 60 dB, from the slope of its backward-integrated energy
// between -5 and -35 dB (Schroeder, 1965).
static double decayTime(const std::vector<float>& h) {
  std::vector<double> left(h.size() + 1, 0);
  for (size_t i = h.size(); i-- > 0;) left[i] = left[i + 1] + double(h[i]) * h[i];
  size_t a = 0, b = 0;
  for (size_t i = 0; i < h.size(); ++i) {
    const double db = 10 * std::log10(left[i] / left[0]);
    if (!a && db < -5) a = i;
    if (!b && db < -35) b = i;
  }
  return 2 * double(b - a) / kRate;
}

// The tail for one click, in the left ear, through a band when `cutoff` is set.
static std::vector<float> tail(const Space& space, float level, double seconds, double* power = nullptr) {
  auto late = std::make_unique<Late>();
  late->set(space, level);
  std::vector<float> out;
  for (int b = 0; b * kBlock < seconds * kRate; ++b) {
    float in[kBlock] = {}, l[kBlock] = {}, r[kBlock] = {};
    if (!b) in[0] = 1;
    late->process(in, l, r);
    out.insert(out.end(), l, l + kBlock);
    if (power)
      for (int i = 0; i < kBlock; ++i) *power += double(l[i]) * l[i];
  }
  return out;
}

int main() {
  Space room;
  room.front = 4, room.back = 3, room.left = 2, room.right = 3, room.up = 2, room.down = 1.2f;
  const float source[3] = {1.5f, 0.5f, 0};
  Image found[kReflections];
  images(room, source, found);
  // Every image is the source mirrored: the six of the first order in one surface each.
  const float want[6][3] = {{6.5f, 0.5f, 0}, {-7.5f, 0.5f, 0}, {1.5f, 3.5f, 0},
                            {1.5f, -6.5f, 0}, {1.5f, 0.5f, 4}, {1.5f, 0.5f, -2.4f}};
  int matched = 0, first = 0, distinct = 0;
  for (int i = 0; i < kReflections; ++i) {
    if (found[i].order == 1) ++first;
    for (const auto& w : want)
      if (std::fabs(found[i].at[0] - w[0]) + std::fabs(found[i].at[1] - w[1]) + std::fabs(found[i].at[2] - w[2]) < 1e-4f)
        ++matched;
    bool again = false;
    for (int j = 0; j < i; ++j)
      again = again || std::fabs(found[i].at[0] - found[j].at[0]) + std::fabs(found[i].at[1] - found[j].at[1]) +
                               std::fabs(found[i].at[2] - found[j].at[2]) < 1e-4f;
    distinct += !again;
  }
  near("six reflections of the first order", first, 6, 0);
  near("where geometry puts them", matched, 6, 0);
  near("twenty-four places, none twice", distinct, kReflections, 0);

  // A click's reflections arrive as much later than it as their paths are longer: the floor's
  // first, 2.83 m against 1.58 m.
  {
    auto early = std::make_unique<Early>();
    early->aim(room, source, 1);
    std::vector<float> sum;
    for (int b = 0; b < 60; ++b) {
      float in[kBlock] = {}, buses[2 * kDirections][kBlock] = {};
      bool used[2 * kDirections] = {};
      if (!b) in[0] = 1;
      early->process(in, buses, used);
      for (int i = 0; i < kBlock; ++i) {
        float v = 0;
        for (auto& bus : buses) v += bus[i];
        sum.push_back(v);
      }
    }
    int at = 0;
    while (at < int(sum.size()) && sum[size_t(at)] == 0) ++at;
    const double direct = std::sqrt(1.5 * 1.5 + 0.25), floor = std::sqrt(1.5 * 1.5 + 0.25 + 2.4 * 2.4);
    near("the first reflection's delay, in samples", at, (floor - direct) * kRate / kSound, 1);
    near("and its level", sum[size_t(at)], std::sqrt(1 - room.absorption(room.mid)) / floor, 1e-4);
  }

  // The tail takes as long to die as was asked, in small spaces and large.
  for (const float seconds : {0.3f, 0.8f, 2.0f, 5.0f}) {
    Space s = room;
    if (seconds > 1) s.front = 20, s.back = 25, s.left = s.right = 10, s.up = 14;
    s.low = s.mid = s.high = seconds;
    char name[64];
    std::snprintf(name, sizeof name, "a tail of %.1f s decays in that", double(seconds));
    near(name, decayTime(tail(s, 1, seconds * 1.3)), seconds, seconds * 0.12);
  }
  // Its energy is the level asked for.
  {
    Space s = room;
    s.low = s.mid = s.high = 1;
    double power = 0;
    tail(s, 0.5f, 2.5, &power);
    near("the tail carries the energy asked, dB", 10 * std::log10(power / 0.25), 0, 1.5);
  }
  // A small dead room is mostly direct sound at a metre; a cathedral keeps a tenth of it back.
  Space cathedral;
  cathedral.front = 45, cathedral.back = 30, cathedral.left = 12, cathedral.right = 13, cathedral.up = 28;
  cathedral.down = 1.6f, cathedral.mid = 5.5f;
  near("diffuse over direct in a cathedral, dB", 10 * std::log10(cathedral.reverberant()), -13, 4);
  return result();
}
