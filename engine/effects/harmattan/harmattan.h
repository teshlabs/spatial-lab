#pragma once
#include <algorithm>
#include <array>
#include <cmath>
#include "../../core/allpass.h"
#include "../../core/math.h"
#include "../../space/convolver.h"
#include "../../space/encode.h"
#include "loss.h"
#include "room.h"

// A reverb whose tail can ring longer one way than another: a network of sixteen delay lines,
// four each to the front, back, left and right. Every line is heard from its own direction and
// loses level at the rate set for its side and pitch. Lines of a side mix fully with each
// other and only a little with the sides next to them, so each side keeps its own decay. Early
// reflections are worked out by the engine from a box around each sound. A loaded room takes
// the place of both: see room.h. See notes.md.
namespace harmattan {

enum Type { kRoom, kChamber, kHall, kPlate, kHaze, kTypes };
enum Param {
  kType,
  kBefore,     // ms
  kSize,       // m
  kEarly,      // 0 all early reflections to 1 all tail
  kDensity,    // 0 to 1
  kDrift,      // Hz
  kDuck,       // dB, 0 to -24
  kWidth,      // degrees
  kBlend,      // 0 to 1
  kFront, kBack, kLeft, kRight,               // decay, seconds
  kPitch1, kPitch2, kPitch3, kPitch4, kPitch5,   // how much longer or shorter by pitch
  kHeight,     // -1 more below, 1 more above
  kDistance,   // m
  kTone,       // Hz
  kHold,       // 1 to hold the tail
  kParams
};
constexpr int kLines = 16;
constexpr int kSides = 4;   // front, back, left, right; line l belongs to side l % 4
constexpr float kPitches[5] = {100, 400, 1600, 5000, 10000};

class Harmattan {
 public:
  Harmattan() { clear(); }

  void set(const float* p) {
    auto limit = [](float v, float low, float high) { return std::isfinite(v) ? std::min(high, std::max(low, v)) : low; };
    Settings s;
    s.type = int(limit(p[kType], 0, kTypes - 1));
    s.before = limit(p[kBefore], 0, 250);
    s.size = limit(p[kSize], 4, 80);
    s.early = limit(p[kEarly], 0, 1);
    s.density = limit(p[kDensity], 0, 1);
    s.drift = limit(p[kDrift], 0, 2);
    s.duck = limit(p[kDuck], -24, 0);
    s.width = limit(p[kWidth], 0, 360);
    s.blend = limit(p[kBlend], 0, 1);
    for (int i = 0; i < 4; ++i) s.decay[i] = limit(p[kFront + i], 0.2f, 12);
    for (int i = 0; i < 5; ++i) s.pitch[i] = limit(p[kPitch1 + i], 0.2f, 2);
    s.height = limit(p[kHeight], -1, 1);
    s.distance = limit(p[kDistance], 0.5f, 20);
    s.tone = limit(p[kTone], 1000, 20000);
    s.hold = p[kHold] >= 0.5f;
    if (ready_ && std::equal(p, p + kParams, last_)) return;
    std::copy(p, p + kParams, last_);
    const bool shape = !ready_ || s.type != set_.type || s.size != set_.size;
    const bool decay = shape || s.hold != set_.hold || !std::equal(s.decay, s.decay + 4, set_.decay) ||
                       !std::equal(s.pitch, s.pitch + 5, set_.pitch);
    set_ = s;
    ready_ = true;
    if (shape) place();
    if (decay) design();
    aim();
  }

  void clear() {
    fade_ = 1;
    std::copy(want_, want_ + kLines, length_);
    before_ = wantBefore_;
    duckNow_ = set_.duck;
    room_.reset();
    for (float& v : roomTone_) v = 0;
    for (auto& l : lines_) l.fill(0);
    for (auto& a : diffuse_) a.line.clear();
    for (Loss& l : loss_) l.clear();
    pre_.fill(0);
    for (float& v : tone_) v = 0;
    // Each line starts its drift somewhere else.
    for (int l = 0; l < kLines; ++l) phase_[l] = float(l * 7 % kLines) / kLines;
    write_ = 0;
    envelope_ = 0;
    for (auto& o : out_) std::fill(o, o + kBlock, 0.f);
    fresh_ = true;
    resting_ = true;
    quiet_ = 1 << 30;
  }

  // The box round the listener the early reflections come from: its half sizes, and how far
  // ahead of the listener its middle is.
  void box(float half[3], float& ahead) const {
    half[0] = 0.5f * set_.size;
    half[1] = 0.35f * set_.size;
    half[2] = std::max(1.25f, 0.2f * set_.size);
    ahead = std::min(set_.distance, half[0] - 0.5f);
  }
  float beforeMs() const { return set_.before; }
  float tone() const { return tonePole_; }
  /** What the early reflections are turned by. */
  float earlyLevel() const {
    if (room_.frames()) return 0;   // a loaded room has its own
    static constexpr float kWalls[kTypes] = {1, 1, 1, 0, 0.5f};   // a plate has none
    return std::sin(1.5707963f * set_.blend) * std::cos(1.5707963f * set_.early) * kWalls[set_.type];
  }
  /** What the sound's own level is turned by when the reverb is its own. */
  float dryLevel() const { return std::cos(1.5707963f * set_.blend); }
  /** The tail's line directions after width, for the face and the tests. */
  void direction(int line, float& azimuth, float& elevation) const {
    azimuth = azimuth_[line] * set_.width / 360;
    elevation = elevation_[line];
  }
  /** The loudest sample it put out in its last block, all its channels together. */
  float level() const { return std::sqrt(heard_); }
  /** The room loaded in place of the tail and reflections, if one is. See room.h. */
  LoadedRoom& room() { return room_; }
  /** Each line's last block, for tests. */
  const float (&lines() const)[kLines][kBlock] { return out_; }

  // Takes a block of what is sent to it and adds its tail into the field.
  void process(const float* in, float field[kField][kBlock]) {
    float loudest = 0;
    for (int i = 0; i < kBlock; ++i) loudest = std::max(loudest, std::fabs(in[i]));
    quiet_ = loudest > 1e-9f ? 0 : std::min(quiet_ + kBlock, 1 << 30);
    // Once nothing has been sent for longer than it can ring, it rests.
    const bool loaded = room_.frames() > 0;
    const int ring = loaded ? room_.frames() + 2 * LoadedRoom::kChunk + before_ : ringSamples_;
    if (quiet_ > ring && (loaded || !set_.hold)) {
      if (!resting_) clear();
      resting_ = true;
      heard_ = 0;
      return;
    }
    resting_ = false;
    if (fresh_) {
      std::copy(&encodeTo_[0][0], &encodeTo_[0][0] + kLines * kField, &encode_[0][0]);
      inNow_ = inTo_;
      outNow_ = outTo_;
      roomNow_ = roomTo();
      roomEncoding(roomEncode_);
      fresh_ = false;
    }
    // A new size or delay is faded to, since moving a read point would bend the pitch.
    if (fade_ >= 1 && (before_ != wantBefore_ || !std::equal(want_, want_ + kLines, length_))) {
      std::copy(length_, length_ + kLines, old_);
      std::copy(want_, want_ + kLines, length_);
      oldBefore_ = before_;
      before_ = wantBefore_;
      fade_ = 0;
    }
    heard_ = 0;
    if (loaded)
      convolve(in, field);
    else
      ring16(in, field);
  }

 private:
  static constexpr float kRoomLevel = 0.92f;   // a response of unit energy as loud as the types
  static constexpr int kLineSize = 1 << 15;
  static constexpr int kPreSize = 1 << 14;
  static constexpr float kDepth = 8;   // samples a line's length drifts either way

  struct Settings {
    int type = kHall;
    float before = 0, size = 20, early = 0.5f, density = 0.8f, drift = 0, duck = 0, width = 360, blend = 0.3f;
    float decay[4] = {2, 2, 2, 2}, pitch[5] = {1, 1, 1, 1, 1};
    float height = 0, distance = 1, tone = 20000;
    bool hold = false;
  };
  // What makes each type itself: the spread of its line lengths against the size, how diffuse
  // the way in is, and how far its lines mix.
  struct Character {
    // mix: how far a side passes on, radians. trim: brings the types to one loudness, dB.
    float shortest, longest, diffusion, mix, drift, trim;
  };
  static const Character& character(int type) {
    static constexpr Character kCharacters[kTypes] = {
        {0.55f, 1.6f, 0.55f, 0.030f, 0.4f, 0.0f},    // room
        {0.60f, 1.5f, 0.65f, 0.035f, 0.4f, -0.2f},   // chamber
        {0.70f, 1.9f, 0.62f, 0.030f, 0.4f, -0.2f},   // hall
        {0.25f, 0.8f, 0.72f, 0.045f, 0.4f, 0.35f},   // plate: short lines, dense at once
        {0.80f, 2.2f, 0.75f, 0.040f, 0.6f, -0.4f},    // haze: long, soft and always moving
    };
    return kCharacters[type];
  }

  static bool prime(int n) {
    for (int d = 3; d * d <= n; d += 2)
      if (n % d == 0) return false;
    return n % 2;
  }

  // Line lengths, directions and which lines mix.
  void place() {
    const Character& c = character(set_.type);
    const float crossing = set_.size / 343 * 48000;   // samples to cross the room
    for (int l = 0; l < kLines; ++l) {
      // Spread geometrically, shuffled so that neighbouring lines are unlike in length.
      const float at = float((l * 9) % kLines) / (kLines - 1);
      float length = crossing * c.shortest * std::pow(c.longest / c.shortest, at);
      // Short lines ring on a few tones, so even a small room keeps them some length.
      length = std::min(float(kLineSize - 2 * kDepth - 4), std::max(1500.f * std::pow(3.4f, at), length));
      int n = int(length) | 1;
      while (!prime(n)) n += 2;
      want_[l] = n;
    }
    // Until it has played, a change is simply taken; after that it is faded to.
    if (fresh_) std::copy(want_, want_ + kLines, length_);
    static constexpr float kCentres[kSides] = {0, 3.1415927f, 1.5707963f, -1.5707963f};
    for (int l = 0; l < kLines; ++l) {
      const int k = l / kSides;
      azimuth_[l] = std::remainder(kCentres[l % kSides] + (k & 1 ? -0.33f : 0.33f), 6.2831853f);
      elevation_[l] = (k & 2 ? -0.6f : 0.6f) * (k == 1 || k == 2 ? 0.6f : 1.f);
    }
    cos_ = std::cos(c.mix);
    sin_ = std::sin(c.mix);
  }

  // The lines of each side turn among themselves, then each side passes a little to the sides
  // next to it. Both keep the energy of the whole.
  void mix(float v[kLines]) const {
    for (int side = 0; side < kSides; ++side) {
      float &a = v[side], &b = v[side + 4], &c = v[side + 8], &d = v[side + 12];
      const float sum = 0.5f * (a + b + c + d);
      const float e = a - sum, f = b - sum, g = c - sum, h = d - sum;
      a = f;
      b = g;
      c = h;
      d = e;
    }
    // Front to left, left to back, back to right, right to front.
    static constexpr int kNext[4][2] = {{0, 2}, {2, 1}, {1, 3}, {3, 0}};
    for (const auto& pair : kNext)
      for (int k = 0; k < 4; ++k) {
        float &a = v[4 * k + pair[0]], &b = v[4 * k + pair[1]];
        const float x = a, y = b;
        a = cos_ * x - sin_ * y;
        b = sin_ * x + cos_ * y;
      }
  }

  void design() {
    float power = 0, longest = 0;
    for (int l = 0; l < kLines; ++l) {
      float db[5];
      for (int i = 0; i < 5; ++i) {
        const float t = set_.decay[l % kSides] * set_.pitch[i];
        longest = std::max(longest, t);
        // The diffusion on the way in smears each arrival, which measures as 2% more decay.
        db[i] = set_.hold ? 0.f : -60.f * float(want_[l]) / (48000.f * 0.98f * t);
      }
      loss_[l].design(db, kPitches, fresh_);
      // What comes out of a loop that loses this much, for each sample put in.
      const float g = dbToGain(-60.f * float(want_[l]) / (48000.f * set_.decay[l % kSides]));
      power += g * g / (1 - g * g);
    }
    // Longer tails are turned down so that all of them are as loud.
    if (!set_.hold) level_ = 1.2f / std::sqrt(power / kLines);
    ringSamples_ = int(longest * 48000 * 1.2f) + 48000 / 4;
  }

  void aim() {
    const Character& c = character(set_.type);
    wantBefore_ = std::max(1, int(set_.before * 48));
    if (fresh_) {
      before_ = wantBefore_;
      duckNow_ = set_.duck;
    }
    const float diffusion = c.diffusion * (0.3f + 0.7f * set_.density);
    static constexpr int kDelays[4] = {142, 107, 379, 277};
    for (int i = 0; i < 4; ++i) {
      diffuse_[i].delay = kDelays[i];
      diffuse_[i].g = i < 2 ? std::min(0.75f, diffusion + 0.05f) : diffusion;
    }
    // A little movement is always there: it keeps single tones from standing out of the tail.
    drift_ = std::max(set_.drift, c.drift);
    tonePole_ = set_.tone >= 19999 ? 1.f : 1 - std::exp(-6.2831853f * set_.tone / 48000);
    inTo_ = set_.hold ? 0.f : 0.25f;
    outTo_ = level_ * dbToGain(c.trim) * std::sin(1.5707963f * set_.blend) * std::sin(1.5707963f * set_.early);
    for (int l = 0; l < kLines; ++l) {
      float azimuth, elevation, g[kField];
      direction(l, azimuth, elevation);
      encode3(azimuth, elevation, g);
      // Height tips the level up or down.
      const float tip = 1 + 0.8f * set_.height * std::sin(elevation_[l]);
      for (int h = 0; h < kField; ++h) encodeTo_[l][h] = g[h] * tip;
    }
  }

  // One sample of what is sent in: delayed, and how far it ducks what comes out.
  float feed(float in, float level, float& duck) {
    const float attack = 0.0041f, release = 0.000083f;   // about 5 and 250 ms
    const float size = std::fabs(in);
    envelope_ += (size > envelope_ ? attack : release) * (size - envelope_);
    // Full ducking from -20 dBFS up, none below -40.
    const float over = envelope_ > 0.01f ? std::min(1.f, (gainToDb(envelope_) + 40) / 20) : 0.f;
    duckNow_ += 0.002f * (set_.duck - duckNow_);
    duck = duckNow_ < -0.001f && over > 0 ? dbToGain(duckNow_ * over) : 1.f;
    fade_ = std::min(1.f, fade_ + 1.f / kFade);
    pre_[write_ & (kPreSize - 1)] = in * level;
    float x = pre_[(write_ - before_) & (kPreSize - 1)];
    if (fade_ < 1) x = fade_ * x + (1 - fade_) * pre_[(write_ - oldBefore_) & (kPreSize - 1)];
    return x;
  }

  // The sixteen lines.
  void ring16(const float* in, float field[kField][kBlock]) {
    const float inStep = (inTo_ - inNow_) / kBlock, outStep = (outTo_ - outNow_) / kBlock;
    float duck[kBlock];
    for (int i = 0; i < kBlock; ++i) {
      inNow_ += inStep;
      float x = feed(in[i], inNow_, duck[i]) + 1e-18f;
      for (auto& a : diffuse_) x = a.tick(x);

      float v[kLines];
      for (int l = 0; l < kLines; ++l) v[l] = loss_[l].tick(read(l));
      outNow_ += outStep;
      float energy = 0;
      for (int l = 0; l < kLines; ++l) {
        out_[l][i] = v[l] * outNow_ * duck[i];
        energy += out_[l][i] * out_[l][i];
      }
      heard_ = std::max(heard_, energy);
      mix(v);
      for (int l = 0; l < kLines; ++l) lines_[l][write_ & (kLineSize - 1)] = v[l] + (l & 1 ? -x : x);
      ++write_;
    }
    for (int l = 0; l < kLines; ++l)
      for (int h = 0; h < kField; ++h) {
        const float step = (encodeTo_[l][h] - encode_[l][h]) / kBlock;
        for (int i = 0; i < kBlock; ++i) field[h][i] += out_[l][i] * (encode_[l][h] + step * float(i + 1));
        encode_[l][h] = encodeTo_[l][h];
      }
    for (Loss& l : loss_) l.flush();
  }

  // The loaded room, with the same delay, duck, tone and blend.
  void convolve(const float* in, float field[kField][kBlock]) {
    float delayed[kBlock], duck[kBlock], answer[LoadedRoom::kChannels][kBlock];
    for (int i = 0; i < kBlock; ++i) {
      delayed[i] = feed(in[i], 1, duck[i]);
      ++write_;
    }
    room_.process(delayed, answer);
    float to[LoadedRoom::kChannels][kField];
    roomEncoding(to);
    const float step = (roomTo() - roomNow_) / kBlock;
    float energy[kBlock] = {};
    for (int c = 0; c < room_.channels(); ++c) {
      float level = roomNow_;
      for (int i = 0; i < kBlock; ++i) {
        level += step;
        roomTone_[c] += tonePole_ * (answer[c][i] - roomTone_[c]) + 1e-20f;
        answer[c][i] = roomTone_[c] * level * duck[i];
        energy[i] += answer[c][i] * answer[c][i];
      }
      for (int h = 0; h < kField; ++h) {
        const float from = roomEncode_[c][h], by = (to[c][h] - from) / kBlock;
        if (from != 0 || by != 0)
          for (int i = 0; i < kBlock; ++i) field[h][i] += answer[c][i] * (from + by * float(i + 1));
        roomEncode_[c][h] = to[c][h];
      }
    }
    roomNow_ = roomTo();
    heard_ = *std::max_element(energy, energy + kBlock);
  }

  float roomTo() const { return kRoomLevel * std::sin(1.5707963f * set_.blend); }

  // Where each channel of a loaded room is heard from. One channel is ahead; two are either
  // side, as far as width puts them; four are first-order ambisonics in the field's own order
  // and scaling (AmbiX), with width narrowing left and right.
  void roomEncoding(float g[LoadedRoom::kChannels][kField]) const {
    std::fill(&g[0][0], &g[0][0] + LoadedRoom::kChannels * kField, 0.f);
    const float turn = set_.width / 360 * 1.5707963f;
    if (room_.channels() == 1) encode3(0, 0, g[0]);
    if (room_.channels() == 2) {
      encode3(turn, 0, g[0]);
      encode3(-turn, 0, g[1]);
    }
    if (room_.channels() == 4) {
      for (int c = 0; c < 4; ++c) g[c][c] = 1;
      g[1][1] = set_.width / 360;
    }
  }

  // A line's signal `delay` samples back, between samples by a cubic through four of them,
  // which dulls far less than a straight line.
  float at(int l, float delay) const {
    const int whole = int(delay);
    const float t = delay - float(whole);
    auto back = [&](int k) { return lines_[l][(write_ - k) & (kLineSize - 1)]; };
    const float y0 = back(whole - 1), y1 = back(whole), y2 = back(whole + 1), y3 = back(whole + 2);
    return y1 + 0.5f * t * (y2 - y0 + t * (2 * y0 - 5 * y1 + 4 * y2 - y3 + t * (3 * (y1 - y2) + y3 - y0)));
  }

  float read(int l) {
    phase_[l] += drift_ * (0.7f + 0.04f * float(l)) / 48000;
    if (phase_[l] >= 1) phase_[l] -= 1;
    const float wave = kDepth * (4 * std::fabs(phase_[l] - 0.5f) - 1);
    float v = at(l, float(length_[l]) + wave);
    if (fade_ < 1) v = fade_ * v + (1 - fade_) * at(l, float(old_[l]) + wave);
    tone_[l] += tonePole_ * (v - tone_[l]);
    if (!(std::fabs(tone_[l]) > 1e-18f)) tone_[l] = 0;
    return tonePole_ < 1 ? tone_[l] : v;
  }

  Settings set_;
  float last_[kParams] = {};
  bool ready_ = false, fresh_ = true, resting_ = true;
  std::array<std::array<float, kLineSize>, kLines> lines_;
  std::array<float, kPreSize> pre_;
  Allpass diffuse_[4];
  Loss loss_[kLines];
  LoadedRoom room_;
  float roomEncode_[LoadedRoom::kChannels][kField] = {}, roomTone_[LoadedRoom::kChannels] = {};
  float roomNow_ = 0, heard_ = 0;
  // The line lengths and the delay before the tail: in use, being left, and asked for.
  static constexpr int kFade = 2400;
  int length_[kLines] = {}, old_[kLines] = {}, want_[kLines] = {};
  int before_ = 1, oldBefore_ = 1, wantBefore_ = 1;
  float fade_ = 1, duckNow_ = 0;
  float azimuth_[kLines] = {}, elevation_[kLines] = {};
  float phase_[kLines] = {}, tone_[kLines] = {};
  float cos_ = 1, sin_ = 0, drift_ = 0, tonePole_ = 1, level_ = 1, envelope_ = 0;
  float inNow_ = 0, inTo_ = 0, outNow_ = 0, outTo_ = 0;
  float encode_[kLines][kField] = {}, encodeTo_[kLines][kField] = {};
  float out_[kLines][kBlock] = {};
  int write_ = 0, quiet_ = 1 << 30, ringSamples_ = 48000;
};

}  // namespace harmattan
