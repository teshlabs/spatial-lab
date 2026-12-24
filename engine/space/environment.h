#pragma once
// A rectangular space round the listener. Its first and second reflections are found by the
// image-source method (Allen and Berkley, J. Acoust. Soc. Am. 65, 1979): each is the sound
// again, later, quieter and from where its mirror image stands. The dense tail after them is a
// feedback delay network with its decay set for each band (Jot and Chaigne, AES 90th
// Convention, 1991), at the level room acoustics gives a diffuse field against the direct sound
// (Kuttruff, Room Acoustics, chapter 5).
#include <algorithm>
#include <cmath>
#include <vector>
#include "../core/math.h"
#include "../core/simd.h"
#include "convolver.h"

namespace environment {

constexpr float kRate = 48000.f;
constexpr float kSound = 343.f;   // metres a second
constexpr int kReflections = 24;  // six of the first order and eighteen of the second
constexpr int kDirections = 14;   // where reflections are heard from: the faces and corners of a cube

struct Space {
  // Metres from the listener to each surface.
  float front = 3, back = 3, left = 2.5f, right = 2.5f, up = 2, down = 1.2f;
  // Seconds to fall by 60 dB in the low, middle and high bands.
  float low = 0.5f, mid = 0.4f, high = 0.3f;

  float volume() const { return (front + back) * (left + right) * (up + down); }
  float surface() const {
    const float x = front + back, y = left + right, z = up + down;
    return 2 * (x * y + y * z + x * z);
  }
  // The share of energy a surface takes, from the decay time (Eyring's formula, solved for it).
  float absorption(float seconds) const {
    return 1 - std::exp(-0.161f * volume() / (surface() * std::max(seconds, 0.02f)));
  }
  // Energy of the diffuse field over that of the direct sound 1 m from a source.
  float reverberant() const {
    const float a = absorption(mid);
    return 16 * kPi * (1 - a) / (surface() * a);
  }
};

// The direction of bus `k`, x ahead, y left, z up.
inline const float* direction(int k) {
  static const float c = 0.57735027f;
  static const float d[kDirections][3] = {
      {1, 0, 0},  {-1, 0, 0},  {0, 1, 0},   {0, -1, 0}, {0, 0, 1},  {0, 0, -1}, {c, c, c},
      {c, -c, c}, {-c, c, c},  {-c, -c, c}, {c, c, -c}, {c, -c, -c}, {-c, c, -c}, {-c, -c, -c}};
  return d[k];
}

struct Image {
  float at[3];
  int order;
};

// The images of a source at `source` in `space`: the source mirrored in one surface, or two.
inline void images(const Space& space, const float source[3], Image out[kReflections]) {
  const float walls[3][2] = {{space.front, -space.back}, {space.left, -space.right}, {space.up, -space.down}};
  float inside[3];
  for (int a = 0; a < 3; ++a) inside[a] = std::max(walls[a][1] + 0.1f, std::min(walls[a][0] - 0.1f, source[a]));
  int n = 0;
  const auto image = [&](int order) {
    Image& i = out[n++];
    std::copy(inside, inside + 3, i.at);
    i.order = order;
    return i.at;
  };
  for (int a = 0; a < 3; ++a) {
    for (int w = 0; w < 2; ++w) image(1)[a] = 2 * walls[a][w] - inside[a];
    // Off one surface and then the one facing it.
    const float span = 2 * (walls[a][0] - walls[a][1]);
    image(2)[a] = inside[a] + span;
    image(2)[a] = inside[a] - span;
  }
  for (int a = 0; a < 3; ++a)
    for (int b = a + 1; b < 3; ++b)
      for (int w = 0; w < 2; ++w)
        for (int v = 0; v < 2; ++v) {
          float* at = image(2);
          at[a] = 2 * walls[a][w] - inside[a];
          at[b] = 2 * walls[b][v] - inside[b];
        }
}

// The energy of the first and second reflections of a source, against its direct sound at 1 m.
inline float energy(const Space& space, const float source[3]) {
  Image found[kReflections];
  images(space, source, found);
  const float kept = 1 - space.absorption(space.mid);
  float sum = 0;
  for (const Image& i : found) {
    const float travel = i.at[0] * i.at[0] + i.at[1] * i.at[1] + i.at[2] * i.at[2];
    sum += (i.order == 1 ? kept : kept * kept) / std::max(travel, 1.f);
  }
  return sum;
}

// One sound's reflections: its last moments, and where in them each reflection is read.
class Early {
 public:
  static constexpr int kSize = 1 << 15;   // 0.68 s, more than the longest second reflection used

  struct Tap {
    int delay = 0;
    float gain = 0;
    int bus = 0;   // order and direction together
  };

  Early() : line_(kSize + kBlock, 0.f) {}

  void clear() {
    std::fill(line_.begin(), line_.end(), 0.f);
    write_ = 0;
    fresh_ = true;
  }

  // Starts at these reflections, for an aim that follows to fade from.
  void begin(const Space& space, const float position[3], float gain) {
    aim(space, position, gain);
    std::copy(next_, next_ + kReflections, taps_);
    fresh_ = changed_ = false;
  }

  // Makes the next aim work the reflections out again, for a space that has changed.
  void retune() { gain_ = -1; }

  // Sets where the reflections of a sound at `position` fall, at a level of `gain` for a
  // reflection that has travelled 1 m.
  void aim(const Space& space, const float exact[3], float gain) {
    // Worked out for places 2 cm apart, so that where a sound has been does not change what it
    // gives: a render and playback that reach a place by different steps hear the same.
    float position[3];
    for (int a = 0; a < 3; ++a) position[a] = std::floor(exact[a] * 50 + 0.5f) / 50;
    if (!fresh_ && gain == gain_ && position[0] == at_[0] && position[1] == at_[1] && position[2] == at_[2]) return;
    gain_ = gain;
    std::copy(position, position + 3, at_);
    Image found[kReflections];
    images(space, position, found);
    const float direct = std::sqrt(position[0] * position[0] + position[1] * position[1] + position[2] * position[2]);
    const float kept = std::sqrt(1 - space.absorption(space.mid));
    for (int i = 0; i < kReflections; ++i) {
      const float* p = found[i].at;
      const float travel = std::sqrt(p[0] * p[0] + p[1] * p[1] + p[2] * p[2]);
      int nearest = 0;
      float best = -1e9f;
      for (int k = 0; k < kDirections; ++k) {
        const float* d = direction(k);
        const float dot = p[0] * d[0] + p[1] * d[1] + p[2] * d[2];
        if (dot > best) best = dot, nearest = k;
      }
      Tap& tap = next_[i];
      tap.delay = std::max(0, std::min(kSize - 1, int((travel - direct) * kRate / kSound + 0.5f)));
      tap.gain = gain * (found[i].order == 1 ? kept : kept * kept) / std::max(travel, 1.f);
      tap.bus = (found[i].order - 1) * kDirections + nearest;
    }
    changed_ = true;
  }

  // Takes a block of the sound and adds its reflections to the buses. When the taps have moved,
  // the old ones fade out as the new ones fade in, so nothing bends in pitch or clicks.
  void process(const float* in, float buses[2 * kDirections][kBlock], bool used[2 * kDirections]) {
    float* line = line_.data();
    std::copy(in, in + kBlock, line + write_);
    // The start is kept again past the end, so that any block can be read in one piece.
    if (write_ == 0) std::copy(in, in + kBlock, line + kSize);
    const int start = write_;
    write_ = (write_ + kBlock) & (kSize - 1);
    if (fresh_) std::copy(next_, next_ + kReflections, taps_), changed_ = fresh_ = false;
    for (int i = 0; i < kReflections; ++i) {
      if (!changed_) {
        add(line + ((start - taps_[i].delay) & (kSize - 1)), taps_[i].gain, 0, buses[taps_[i].bus]);
        used[taps_[i].bus] = used[taps_[i].bus] || taps_[i].gain != 0;
        continue;
      }
      const Tap& from = taps_[i];
      const Tap& to = next_[i];
      add(line + ((start - from.delay) & (kSize - 1)), from.gain, -from.gain / kBlock, buses[from.bus]);
      add(line + ((start - to.delay) & (kSize - 1)), 0, to.gain / kBlock, buses[to.bus]);
      used[from.bus] = used[to.bus] = true;
    }
    if (changed_) std::copy(next_, next_ + kReflections, taps_), changed_ = false;
  }

 private:
  // Adds `in` at a level that starts at `gain` and moves by `step` each sample.
  static void add(const float* in, float gain, float step, float* out) {
    F4 level = {gain + step, gain + 2 * step, gain + 3 * step, gain + 4 * step};
    const F4 move = splat4(4 * step);
    for (int i = 0; i < kBlock; i += 4, level += move) store4(out + i, load4(out + i) + load4(in + i) * level);
  }

  std::vector<float> line_;
  int write_ = 0;
  Tap taps_[kReflections], next_[kReflections];
  float at_[3] = {}, gain_ = 0;
  bool fresh_ = true, changed_ = false;
};

// The tail: sixteen delay lines that feed one another through an orthogonal matrix.
class Late {
 public:
  static constexpr int kLines = 16;
  static constexpr int kMost = 1 << 14;

  Late() : lines_(size_t(kLines) * kMost, 0.f), before_(kMost, 0.f) {}

  // `level` is the amplitude of the tail in each ear against a unit source.
  void set(const Space& space, float level) {
    // Lines spread about the mean time between reflections, and no two sharing a factor.
    static const int kPrimes[kLines] = {443, 491, 557, 613, 677, 743, 811, 877, 953, 1031, 1103, 1187, 1279, 1361, 1451, 1543};
    const float between = 4 * space.volume() / space.surface() / kSound;
    const float scale = std::max(0.6f, std::min(8.f, between * kRate / 450.f));
    float total = 0;
    for (int i = 0; i < kLines; ++i) {
      length_[i] = std::min(kMost - kBlock, std::max(kBlock + 1, int(float(kPrimes[i]) * scale))) | 1;
      total += float(length_[i]);
      const float gain[3] = {decay(length_[i], space.high), decay(length_[i], space.mid), decay(length_[i], space.low)};
      high_[i] = gain[0];
      mid_[i] = gain[1] - gain[0];
      low_[i] = gain[2] - gain[1];
    }
    // The tail begins once reflections are too dense to tell apart: about the square root of the
    // volume in milliseconds (Polack, 1992).
    wait_ = std::min(kMost - 1, int(0.001f * std::sqrt(space.volume()) * kRate));
    // What goes in comes out spread over the decay; this scales the whole of it to `level`.
    const float energy = float(kLines) * kRate * space.mid / (13.8f * total);
    level_ = level / std::sqrt(std::max(energy, 1e-6f));
  }

  void clear() {
    std::fill(lines_.begin(), lines_.end(), 0.f);
    std::fill(before_.begin(), before_.end(), 0.f);
    for (int i = 0; i < kLines; ++i) slow_[i] = fast_[i] = 0;
    for (auto& a : allpass_) std::fill(std::begin(a), std::end(a), 0.f);
    both_[0] = both_[1] = 0;
    at_ = 0;
  }

  void process(const float* in, float* left, float* right) {
    static const int kSpread[4] = {113, 162, 241, 399};
    const float fast = 1 - std::exp(-2 * kPi * 4000 / kRate), slow = 1 - std::exp(-2 * kPi * 500 / kRate);
    const float common = 1 - std::exp(-2 * kPi * 700 / kRate);
    for (int n = 0; n < kBlock; ++n, ++at_) {
      before_[at_ & (kMost - 1)] = in[n];
      float x = before_[(at_ - wait_) & (kMost - 1)];
      // Four all-passes smear each arrival before it enters the network.
      for (int a = 0; a < 4; ++a) {
        float& kept = allpass_[a][at_ % kSpread[a]];
        const float out = kept - 0.6f * x;
        kept = x + 0.6f * out;
        x = out;
      }
      float v[kLines];
      for (int i = 0; i < kLines; ++i) {
        const float y = lines_[size_t(i) * kMost + ((at_ - length_[i]) & (kMost - 1))];
        fast_[i] += fast * (y - fast_[i]);
        slow_[i] += slow * (y - slow_[i]);
        v[i] = high_[i] * y + mid_[i] * fast_[i] + low_[i] * slow_[i];
      }
      // Two sign patterns that are unlike each other give the two ears their own tails.
      float l = 0, r = 0;
      for (int i = 0; i < kLines; ++i) {
        l += i & 1 ? -v[i] : v[i];
        r += i & 2 ? -v[i] : v[i];
      }
      for (int step = 1; step < kLines; step <<= 1)
        for (int i = 0; i < kLines; i += 2 * step)
          for (int j = i; j < i + step; ++j) {
            const float a = v[j], b = v[j + step];
            v[j] = a + b;
            v[j + step] = a - b;
          }
      for (int i = 0; i < kLines; ++i) lines_[size_t(i) * kMost + (at_ & (kMost - 1))] = 0.25f * v[i] + 0.25f * x;
      // Below some 700 Hz the two ears of a head in a diffuse field hear nearly the same.
      both_[0] += common * (l - both_[0]);
      both_[1] += common * (r - both_[1]);
      left[n] += level_ * l;
      right[n] += level_ * (r - both_[1] + both_[0]);
    }
  }

 private:
  static float decay(int length, float seconds) {
    return std::pow(10.f, -3.f * float(length) / (kRate * std::max(seconds, 0.02f)));
  }

  std::vector<float> lines_, before_;
  int length_[kLines] = {}, wait_ = 0;
  float high_[kLines] = {}, mid_[kLines] = {}, low_[kLines] = {};
  float fast_[kLines] = {}, slow_[kLines] = {};
  float allpass_[4][400] = {};
  float both_[2] = {};
  float level_ = 0;
  unsigned at_ = 0;
};

}  // namespace environment
