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
// Where reflections are heard from: the faces and corners of a cube, and for the second room
// model its edges too. Songs made before keep to the first fourteen.
constexpr int kDirections = 26;
constexpr int kFirstDirections = 14;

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
  static const float c = 0.57735027f, h = 0.70710678f;
  static const float d[kDirections][3] = {
      {1, 0, 0},  {-1, 0, 0},  {0, 1, 0},   {0, -1, 0}, {0, 0, 1},  {0, 0, -1}, {c, c, c},
      {c, -c, c}, {-c, c, c},  {-c, -c, c}, {c, c, -c}, {c, -c, -c}, {-c, c, -c}, {-c, -c, -c},
      {h, h, 0},  {h, -h, 0},  {-h, h, 0},  {-h, -h, 0}, {h, 0, h},   {h, 0, -h},  {-h, 0, h},
      {-h, 0, -h}, {0, h, h},  {0, h, -h},  {0, -h, h},  {0, -h, -h}};
  return d[k];
}

struct Image {
  float at[3];
  int order;
  int surfaces[3];   // the surfaces it met, as 2 * axis + (0 toward the axis, 1 against); -1 none
};

// What a surface takes of the energy at low, middle and high frequencies. Typical figures for
// each finish: M. Vorlaender, Auralization (2008), appendix; H. Kuttruff, Room Acoustics.
constexpr int kMaterials = 12;
inline const float* material(int m) {
  static const float table[kMaterials][3] = {
      {0, 0, 0},          {0.03f, 0.03f, 0.05f},   // none given; plaster
      {0.2f, 0.06f, 0.04f},  {0.25f, 0.1f, 0.08f},    // glass; wood panel
      {0.08f, 0.35f, 0.65f}, {0.5f, 0.85f, 0.9f},     // carpet; studio absorber
      {0.45f, 0.75f, 0.8f},  {0.02f, 0.02f, 0.04f},   // audience; stone
      {0.15f, 0.55f, 0.7f},  {0.35f, 0.7f, 0.75f},    // curtain; absorbing ceiling
      {0.3f, 0.6f, 0.7f},    {0.2f, 0.5f, 0.7f}};     // car seat; car lining
  return table[m >= 0 && m < kMaterials ? m : 0];
}

// Of what meets a surface, this share is scattered rather than mirrored: it goes to the tail.
constexpr float kScattered = 0.2f;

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
    i.surfaces[0] = i.surfaces[1] = i.surfaces[2] = -1;
    return &i;
  };
  for (int a = 0; a < 3; ++a) {
    for (int w = 0; w < 2; ++w) {
      Image* i = image(1);
      i->at[a] = 2 * walls[a][w] - inside[a];
      i->surfaces[0] = 2 * a + w;
    }
    // Off one surface and then the one facing it.
    const float span = 2 * (walls[a][0] - walls[a][1]);
    for (int w = 0; w < 2; ++w) {
      Image* i = image(2);
      i->at[a] = inside[a] + (w ? -span : span);
      i->surfaces[0] = 2 * a, i->surfaces[1] = 2 * a + 1;
    }
  }
  for (int a = 0; a < 3; ++a)
    for (int b = a + 1; b < 3; ++b)
      for (int w = 0; w < 2; ++w)
        for (int v = 0; v < 2; ++v) {
          Image* i = image(2);
          i->at[a] = 2 * walls[a][w] - inside[a];
          i->at[b] = 2 * walls[b][v] - inside[b];
          i->surfaces[0] = 2 * a + w, i->surfaces[1] = 2 * b + v;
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
    float high = 1;   // what is kept above the middle, by the surfaces met and the longer way
  };

  Early() : line_(kSize + kBlock, 0.f) {}

  void clear() {
    std::fill(line_.begin(), line_.end(), 0.f);
    write_ = 0;
    fresh_ = true;
  }

  // Starts at these reflections, for an aim that follows to fade from.
  void begin(const Space& space, const float position[3], float gain, float target = -1, const float* surfaces = nullptr) {
    aim(space, position, gain, target, surfaces);
    std::copy(next_, next_ + kReflections, taps_);
    fresh_ = changed_ = false;
  }

  // Makes the next aim work the reflections out again, for a space that has changed.
  void retune() { gain_ = -1; }

  // Sets where the reflections of a sound at `position` fall, at a level of `gain` for a
  // reflection that has travelled 1 m.
  // With `target` at 0 or above, the reflections are scaled to that energy against a gain of 1,
  // as the second room model has them.
  // With `surfaces`, the material of each of the six, the second model's finishes are heard.
  void aim(const Space& space, const float exact[3], float gain, float target = -1, const float* surfaces = nullptr) {
    // Worked out for places 2 cm apart, so that where a sound has been does not change what it
    // gives: a render and playback that reach a place by different steps hear the same.
    float position[3];
    for (int a = 0; a < 3; ++a) position[a] = std::floor(exact[a] * 50 + 0.5f) / 50;
    if (!fresh_ && gain == gain_ && target == target_ && position[0] == at_[0] && position[1] == at_[1] && position[2] == at_[2]) return;
    gain_ = gain;
    target_ = target;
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
      for (int k = 0; k < (surfaces ? kDirections : kFirstDirections); ++k) {
        const float* d = direction(k);
        const float dot = p[0] * d[0] + p[1] * d[1] + p[2] * d[2];
        if (dot > best) best = dot, nearest = k;
      }
      Tap& tap = next_[i];
      tap.delay = std::max(0, std::min(kSize - 1, int((travel - direct) * kRate / kSound + 0.5f)));
      tap.gain = gain * (found[i].order == 1 ? kept : kept * kept) / std::max(travel, 1.f);
      tap.bus = (found[i].order - 1) * kDirections + nearest;
      tap.high = 1;
      if (surfaces) {
        // What arrives after 80 ms is what the tail stands for already: half its power.
        const float among = tap.delay < kRate * 2 / 25 ? 1.f : 0.70710678f;
        float mid = 1, high = 1;
        for (const int s : found[i].surfaces) {
          if (s < 0) continue;
          const int m = int(surfaces[s]);
          const float taken = m ? material(m)[1] : space.absorption(space.mid);
          const float above = m ? material(m)[2] : space.absorption(space.high);
          mid *= std::sqrt((1 - taken) * (1 - kScattered));
          high *= std::sqrt((1 - above) / std::max(1 - taken, 0.02f));
        }
        tap.gain = gain * among * mid / std::max(travel, 1.f);
        // ISO 9613-1 at 4 kHz takes 0.024 dB a metre from the longer way.
        tap.high = std::min(1.f, high * std::exp(-0.0028f * std::max(0.f, travel - direct)));
        // A studio's first reflections are held 10 dB under the direct sound (ITU-R BS.1116).
        if (space.mid <= 0.45f && space.volume() < 300 && tap.delay < kRate * 3 / 200)
          tap.gain = std::min(tap.gain, 0.316f * gain / std::max(direct, 1.f));
      }
    }
    if (target >= 0 && gain > 0) {
      // The target is for what arrives in the first 80 ms; later ones are scaled with them.
      float sum = 0;
      for (const Tap& tap : next_)
        if (tap.delay < kRate * 2 / 25) sum += tap.gain * tap.gain;
      // Within 10 dB of what geometry gives.
      const float scale = sum > 0 ? std::max(0.3f, std::min(3.f, gain * std::sqrt(target / sum))) : 1.f;
      for (Tap& tap : next_) tap.gain *= scale;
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
      const Tap& from = taps_[i];
      const Tap& to = next_[i];
      const float* read = line + ((start - from.delay) & (kSize - 1));
      float dulled[kBlock];
      if (from.high < 0.999f) read = dull(line, start - from.delay, from.high, dulled);
      if (!changed_) {
        add(read, from.gain, 0, buses[from.bus]);
        used[from.bus] = used[from.bus] || from.gain != 0;
        continue;
      }
      add(read, from.gain, -from.gain / kBlock, buses[from.bus]);
      float other[kBlock];
      const float* next = line + ((start - to.delay) & (kSize - 1));
      if (to.high < 0.999f) next = dull(line, start - to.delay, to.high, other);
      add(next, 0, to.gain / kBlock, buses[to.bus]);
      used[from.bus] = used[to.bus] = true;
    }
    if (changed_) std::copy(next_, next_ + kReflections, taps_), changed_ = false;
  }

 private:
  // The block of the line starting at `from`, with what is above about 1.5 kHz brought down to
  // `high` of itself. The filter is run in over the samples before, and keeps nothing between
  // blocks, so that a block is the same however the playing came to it.
  static const float* dull(const float* line, int from, float high, float* out) {
    constexpr int kRunIn = 48;   // by which what came earlier is 80 dB down
    float low = line[(from - kRunIn) & (kSize - 1)];
    for (int i = 1 - kRunIn; i < kBlock; ++i) {
      const float x = line[(from + i) & (kSize - 1)];
      low += 0.178f * (x - low) + 1e-20f;
      if (i >= 0) out[i] = low + high * (x - low);
    }
    return out;
  }

  // Adds `in` at a level that starts at `gain` and moves by `step` each sample.
  static void add(const float* in, float gain, float step, float* out) {
    F4 level = {gain + step, gain + 2 * step, gain + 3 * step, gain + 4 * step};
    const F4 move = splat4(4 * step);
    for (int i = 0; i < kBlock; i += 4, level += move) store4(out + i, load4(out + i) + load4(in + i) * level);
  }

  std::vector<float> line_;
  int write_ = 0;
  Tap taps_[kReflections], next_[kReflections];
  float at_[3] = {}, gain_ = 0, target_ = -1;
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
