#pragma once
#include <algorithm>
#include "../../core/math.h"

// Give Way makes room for one sound, the lead: while the lead is heard, a sound is turned down,
// dipped where speech is understood and moved aside, by as much as it is set to.
namespace giveway {

// Places of the numbers in the effect's slot. The lead is the sound's place in the engine.
enum Param { kDown, kDip, kPitch, kAside, kSense, kHold, kIn, kBack, kLead, kParams };

constexpr float kDipQ = 0.7f;

// Every number kept in its range.
inline float kept(int param, float value) {
  constexpr float range[kParams][2] = {{-18, 0},  {-15, 0},   {500, 6000}, {0, 60},  {-60, -10},
                                       {0, 1000}, {5, 200},   {50, 2000},  {-1, 1000}};
  return std::min(range[param][1], std::max(range[param][0], value));
}

constexpr int kBlocksKept = 128;   // enough for the longest Gives in, 200 ms or 75 blocks
constexpr int kWindow = 4;         // blocks the level is held over, longer than a voice's pitch period

inline int blocksFor(float ms) {
  return std::max(1, int(std::min(2000.f, std::max(0.f, ms)) * 48.f / 128.f + 0.5f));
}

// The lead's level block by block. It is fed ahead of the song, so that the others have given way
// by the time it is heard.
class Key {
 public:
  void clear() {
    std::fill(level_, level_ + kBlocksKept, 0.f);
    head_ = 0;
  }
  void push(float level) {
    head_ = (head_ + 1) % kBlocksKept;
    level_[head_] = level;
  }
  // The loudest from the block `back` before the last one pushed to `span` blocks before that,
  // and the few before them. With `span` the blocks of look-ahead this is everything from now
  // to as far ahead as is listened, so that Hold starts when the lead is heard to stop.
  float level(int back, int span) const {
    const int from = std::max(0, back);
    const int to = std::min(kBlocksKept, from + std::max(0, span) + kWindow);
    float most = 0;
    for (int i = from; i < to; ++i) most = std::max(most, level_[(head_ - i + kBlocksKept) % kBlocksKept]);
    return most;
  }

 private:
  float level_[kBlocksKept] = {};
  int head_ = 0;
};

// How far one sound has given way: 0 not at all, 1 as far as it is set to.
class Follower {
 public:
  void clear() { amount_ = 0, held_ = 0; }
  float amount() const { return amount_ * amount_ * (3.f - 2.f * amount_); }

  // One block. `level` is the lead's, and nothing is given way to while `listening` is false.
  float step(float level, float senseDb, float holdMs, float inMs, float backMs, bool listening) {
    if (listening && level > dbToGain(senseDb)) held_ = 1 + int(std::max(0.f, holdMs) * 48.f / 128.f + 0.5f);
    else held_ = listening ? std::max(0, held_ - 1) : 0;
    amount_ = held_ > 0 ? std::min(1.f, amount_ + 1.f / float(blocksFor(inMs)))
                        : std::max(0.f, amount_ - 1.f / float(blocksFor(backMs)));
    // Steps that do not divide one evenly still end where they should.
    if (amount_ > 0.9999f) amount_ = 1;
    if (amount_ < 0.0001f) amount_ = 0;
    return amount();
  }

 private:
  float amount_ = 0;
  int held_ = 0;
};

}  // namespace giveway
