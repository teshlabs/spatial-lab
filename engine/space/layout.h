#pragma once
#include <algorithm>
#include <cmath>
#include "allocentric.h"
#include "encode.h"

// Speaker layouts heard through the sound field. A sound is shared between the speakers of the
// layer at its height by vector base amplitude panning (Pulkki, JAES 45, 1997), and between the
// two layers either side of it at constant power. Each speaker is a fixed point in the field.
// Positions are those of ITU-R BS.2051 where it has the layout, and otherwise those of Dolby's
// and Auro's published home layouts. The order here is the order saved songs use.
enum class Layout {
  Free, Surround51, Surround71, Immersive714,
  Stereo, Quad, Immersive512, Immersive514, Immersive712, Immersive914, Immersive916,
  Auro91, Auro111, Surround222, Count
};

class SpeakerPanner {
 public:
  // The virtual speakers of all the layouts together.
  static constexpr int kSpeakers = 36;
  static constexpr int kChannels = 24;  // of the largest layout
  static constexpr int kLfe = -1;

  // A layout's channels in the order a file holds them: points, with -1 for a low channel.
  struct Set {
    int count;
    int point[kChannels];
  };
  // Where a virtual speaker stands, in degrees.
  struct Point { float azimuth, elevation; };
  static const Point& speaker(int i) { return point(i); }

  static const Set& set(Layout layout) {
    // Named for the points below. WAV's order where its channel mask can say it; 22.2 in the
    // order of BS.2051.
    enum { C, L, R, Lq, Rq, Lw, Rw, Ls, Rs, Ls5, Rs5, Lr, Rr, Cb,
           TFL, TFR, TBL, TBR, TSL, TSR,
           UC, UL, UR, UFL, UFR, USL, USR, US5L, US5R, UBL, UBR, UB,
           T, BC, BL, BR };
    constexpr int F = kLfe;
    static const Set sets[int(Layout::Count)] = {
        {2, {L, R}},                                                    // headphones: a stereo file
        {6, {L, R, C, F, Ls5, Rs5}},
        {8, {L, R, C, F, Lr, Rr, Ls, Rs}},
        {12, {L, R, C, F, Lr, Rr, Ls, Rs, TFL, TFR, TBL, TBR}},
        {2, {L, R}},
        {4, {Lq, Rq, Lr, Rr}},
        {8, {L, R, C, F, Ls5, Rs5, TSL, TSR}},
        {10, {L, R, C, F, Ls5, Rs5, TFL, TFR, TBL, TBR}},
        {10, {L, R, C, F, Lr, Rr, Ls, Rs, TSL, TSR}},
        {14, {L, R, C, F, Lr, Rr, Ls, Rs, TFL, TFR, TBL, TBR, Lw, Rw}},
        {16, {L, R, C, F, Lr, Rr, Ls, Rs, TFL, TFR, TBL, TBR, Lw, Rw, TSL, TSR}},
        {10, {L, R, C, F, Ls5, Rs5, UL, UR, US5L, US5R}},               // Auro 9.1
        {12, {L, R, C, F, Ls5, Rs5, UL, UC, UR, T, US5L, US5R}},        // Auro 11.1
        {24, {Lw, Rw, C, F, Lr, Rr, L, R, Cb, F, Ls, Rs, UFL, UFR, UC, T, UBL, UBR, USL, USR, UB,
              BC, BL, BR}},
    };
    return sets[int(layout)];
  }

  SpeakerPanner() {
    for (int i = 0; i < kSpeakers; ++i) {
      const float az = speakerAzimuth(i), el = speakerElevation(i);
      vector_[i][0] = std::cos(az) * std::cos(el);
      vector_[i][1] = std::sin(az) * std::cos(el);
      vector_[i][2] = std::sin(el);
      encode3(az, el, field_[i]);
    }
    for (int l = 0; l < int(Layout::Count); ++l) arrange(rings_[l], set(static_cast<Layout>(l)));
  }

  static float speakerAzimuth(int i) { return point(i).azimuth * kPi / 180; }
  static float speakerElevation(int i) { return point(i).elevation * kPi / 180; }

  // The 16 field gains for a sound at this direction (radians) in this layout.
  void encode(Layout layout, float azimuth, float elevation, float out[16]) const {
    if (layout == Layout::Free) return encode3(azimuth, elevation, out);
    float share[kSpeakers];
    speakers(layout, azimuth, elevation, share);
    for (int h = 0; h < 16; ++h) out[h] = 0;
    for (int i = 0; i < kSpeakers; ++i)
      if (share[i] != 0)
        for (int h = 0; h < 16; ++h) out[h] += share[i] * field_[i][h];
  }

  // Where a speaker stands in the room as a box, as BS.2127's Cartesian panner has them
  // (third_party/ear). The wides of 9.1 are at BS.2051's 60 degrees as 22.2 has them there.
  static allocentric::Position inBox(int i) {
    constexpr double W = 0.414214;
    static const allocentric::Position places[kSpeakers] = {
        {0, 1, 0},   {-1, 1, 0},  {1, 1, 0},  {-1, 1, 0},  {1, 1, 0},  {-1, W, 0},  {1, W, 0},  {-1, 0, 0},  {1, 0, 0},
        {-1, -1, 0}, {1, -1, 0},  {-1, -1, 0}, {1, -1, 0}, {0, -1, 0},
        {-1, 1, 1},  {1, 1, 1},   {-1, -1, 1}, {1, -1, 1}, {-1, 0, 1}, {1, 0, 1},
        {0, 1, 1},   {-1, 1, 1},  {1, 1, 1},   {-1, 1, 1}, {1, 1, 1},  {-1, 0, 1},  {1, 0, 1},  {-1, -1, 1},
        {1, -1, 1},  {-1, -1, 1}, {1, -1, 1},  {0, -1, 1},
        {0, 0, 1},   {0, 1, -1},  {-1, 1, -1}, {1, 1, -1}};
    return places[i];
  }

  // Zone control: which speakers a sound may not use.
  enum Zones { kAllZones, kNoBack, kNoSides, kScreenOnly, kSurroundOnly, kNoHeights };

  // How much of a sound at this place in the room each speaker of the layout plays. `size` is 0
  // for a point to 1 for the whole room; `snap` is how near a speaker must be to take all of it,
  // or below 0 for never.
  void room(Layout layout, const allocentric::Position& place, double size, double snap, int zones,
            float out[kSpeakers]) const {
    std::fill(out, out + kSpeakers, 0.f);
    const Set& s = set(layout);
    allocentric::Position at[kChannels];
    int point[kChannels], rank[kChannels], n = 0;
    bool shut[kChannels];
    for (int c = 0; c < s.count; ++c) {
      const int i = s.point[c];
      if (i < 0) continue;
      point[n] = i;
      const allocentric::Position p = at[n] = inBox(i);
      shut[n] = (zones == kNoBack && p.y == -1) || (zones == kNoSides && std::fabs(p.x) == 1 && std::fabs(p.y) != 1) ||
                (zones == kScreenOnly && p.y != 1) || (zones == kSurroundOnly && p.y == 1) || (zones == kNoHeights && p.z > 0);
      ++n;
    }
    // Speakers equally near are taken in BS.2127's order: the lower and more central first.
    for (int i = 0; i < n; ++i) {
      const Point& mine = speaker(point[i]);
      rank[i] = 0;
      for (int k = 0; k < n; ++k) {
        const Point& other = speaker(point[k]);
        const float a[4] = {std::fabs(other.elevation), other.elevation, std::fabs(other.azimuth), other.azimuth};
        const float b[4] = {std::fabs(mine.elevation), mine.elevation, std::fabs(mine.azimuth), mine.azimuth};
        rank[i] += std::lexicographical_compare(a, a + 4, b, b + 4);
      }
    }
    const allocentric::Position p = snap < 0 ? place : allocentric::snap(at, n, shut, rank, place, snap);
    double gain[kChannels];
    allocentric::gains(at, n, shut, p, size, size, size, gain);
    for (int i = 0; i < n; ++i) out[point[i]] += float(gain[i]);
  }

  // The field gains of speakers playing these shares.
  void field(const float share[kSpeakers], float out[16]) const {
    for (int h = 0; h < 16; ++h) out[h] = 0;
    for (int i = 0; i < kSpeakers; ++i)
      if (share[i] != 0)
        for (int h = 0; h < 16; ++h) out[h] += share[i] * field_[i][h];
  }

  // How much of a sound at this direction each speaker of the layout plays.
  void speakers(Layout layout, float azimuth, float elevation, float out[kSpeakers]) const {
    std::fill(out, out + kSpeakers, 0.f);
    const Rings& r = rings_[int(layout)];
    // The layers either side of the height; beyond the last one, that one.
    int high = 0;
    while (high < r.layers - 1 && r.elevation[high] < elevation) ++high;
    const int low = elevation < r.elevation[high] && high > 0 ? high - 1 : high;
    float t = 0;
    if (low != high) t = (elevation - r.elevation[low]) / (r.elevation[high] - r.elevation[low]);
    const bool above = r.covered && elevation > r.elevation[r.layers - 1];
    // With height speakers and none overhead, straight up is all the height speakers at once.
    if (above) t = std::min(1.f, (elevation - r.elevation[r.layers - 1]) / (kPi / 2 - r.elevation[r.layers - 1]));
    const float down = std::cos(t * kPi / 2), up = std::sin(t * kPi / 2);
    if (above) {
      const int top = r.layers - 1;
      pan(r, top, azimuth, down, out);
      const float even = up / std::sqrt(float(r.count[top]));
      float power = 0;
      for (int i = 0; i < r.count[top]; ++i) {
        out[r.point[top][i]] += even;
        power += out[r.point[top][i]] * out[r.point[top][i]];
      }
      const float scale = 1 / std::sqrt(power);
      for (int i = 0; i < r.count[top]; ++i) out[r.point[top][i]] *= scale;
      return;
    }
    if (low == high) return pan(r, low, azimuth, 1, out);
    pan(r, low, azimuth, down, out);
    pan(r, high, azimuth, up, out);
  }

 private:
  static constexpr int kLayers = 4, kRound = 16;
  // A layout's speakers by height, each layer's in order round the listener from straight ahead.
  struct Rings {
    int layers = 0;
    float elevation[kLayers] = {};
    int count[kLayers] = {};
    int point[kLayers][kRound] = {};
    bool covered = false;  // speakers above, and none at the very top
  };


  static const Point& point(int i) {
    static const Point points[kSpeakers] = {
        // Ear height: C, L R at 30, at 45, wides at 60, sides, 5.1 surrounds, rears, back centre.
        {0, 0}, {30, 0}, {-30, 0}, {45, 0}, {-45, 0}, {60, 0}, {-60, 0}, {90, 0}, {-90, 0},
        {110, 0}, {-110, 0}, {135, 0}, {-135, 0}, {180, 0},
        // Height speakers of the Atmos layouts.
        {45, 45}, {-45, 45}, {135, 45}, {-135, 45}, {90, 45}, {-90, 45},
        // The upper layer of Auro and 22.2, lower.
        {0, 30}, {30, 30}, {-30, 30}, {45, 30}, {-45, 30}, {90, 30}, {-90, 30}, {110, 30},
        {-110, 30}, {135, 30}, {-135, 30}, {180, 30},
        // Overhead, and 22.2's three below.
        {0, 90}, {0, -30}, {45, -30}, {-45, -30}};
    return points[i];
  }

  static void arrange(Rings& r, const Set& s) {
    int order[kChannels], n = 0;
    for (int c = 0; c < s.count; ++c)
      if (s.point[c] >= 0) order[n++] = s.point[c];
    auto round = [](int i) { return point(i).azimuth < 0 ? point(i).azimuth + 360 : point(i).azimuth; };
    std::sort(order, order + n, [&](int a, int b) {
      return point(a).elevation != point(b).elevation ? point(a).elevation < point(b).elevation
                                                       : round(a) < round(b);
    });
    for (int i = 0; i < n; ++i) {
      const float elevation = point(order[i]).elevation * kPi / 180;
      if (r.layers == 0 || elevation != r.elevation[r.layers - 1]) r.elevation[r.layers++] = elevation;
      r.point[r.layers - 1][r.count[r.layers - 1]++] = order[i];
    }
    const float top = r.elevation[r.layers - 1];
    r.covered = top > 0 && top < kPi / 2 - 0.01f;
  }

  // Adds `level` of a sound at this azimuth into the two speakers of a layer either side of it.
  void pan(const Rings& r, int layer, float azimuth, float level, float out[]) const {
    const int count = r.count[layer];
    const int* ring = r.point[layer];
    if (count == 1) {
      out[ring[0]] += level;
      return;
    }
    constexpr float kTurn = 2 * kPi;
    for (int i = 0; i < count; ++i) {
      const int a = ring[i], b = ring[(i + 1) % count];
      float gap = std::remainder(speakerAzimuth(b) - speakerAzimuth(a), kTurn);
      if (gap <= 0) gap += kTurn;
      float past = std::remainder(azimuth - speakerAzimuth(a), kTurn);
      if (past < -1e-5f) past += kTurn;
      if (past > gap + 1e-5f) continue;
      float ga, gb;
      if (gap < kPi - 0.01f) {
        // Both at the layer's height, the sound's direction as a sum of the two.
        const float x = std::cos(azimuth), y = std::sin(azimuth);
        const float ax = std::cos(speakerAzimuth(a)), ay = std::sin(speakerAzimuth(a));
        const float bx = std::cos(speakerAzimuth(b)), by = std::sin(speakerAzimuth(b));
        const float det = ax * by - ay * bx;
        ga = std::max((x * by - y * bx) / det, 0.f);
        gb = std::max((ax * y - ay * x) / det, 0.f);
        const float norm = std::sqrt(ga * ga + gb * gb);
        ga /= norm;
        gb /= norm;
      } else {
        // Too far apart for that: by how far round it is.
        const float t = std::clamp(past / gap, 0.f, 1.f) * kPi / 2;
        ga = std::cos(t);
        gb = std::sin(t);
      }
      out[a] += level * ga;
      out[b] += level * gb;
      return;
    }
  }

  float vector_[kSpeakers][3], field_[kSpeakers][16];
  Rings rings_[int(Layout::Count)];
};
