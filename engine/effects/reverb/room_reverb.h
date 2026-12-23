#pragma once
#include <array>
#include "../../core/allpass.h"
#include "../../core/math.h"

// The 16-line network of SpaceReverb with the two layers that stop it sounding like pipes:
// all-pass diffusion on the way in, and line lengths that drift slowly. Each line still comes
// out on its own, to be placed in its own direction. All memory is taken at construction.
class RoomReverb {
 public:
  static constexpr int kLines = 16;

  void set(float seconds, float damping) {
    damp_ = damping;
    for (int i = 0; i < kLines; ++i) gain_[i] = std::pow(10.f, -3.f * float(length(i)) / (48000.f * seconds));
  }

  void clear() {
    for (auto& l : lines_) l.fill(0);
    for (auto& a : diffuse_) a.line.clear();
    for (float& v : low_) v = 0;
    write_ = 0;
  }

  RoomReverb() {
    static constexpr int delays[4] = {142, 107, 379, 277};
    for (int i = 0; i < 4; ++i) diffuse_[i].delay = delays[i];
    set(1.6f, 0.35f);
  }

  void tick(float in, float out[kLines]) {
    float x = in + 1e-18f;
    for (auto& a : diffuse_) x = a.tick(x);
    float sum = 0;
    for (int i = 0; i < kLines; ++i) {
      // A slow wave, different for every line, moves its read point by a few samples.
      phase_[i] += (0.1f + 0.03f * float(i)) / 48000.f;
      if (phase_[i] >= 1) phase_[i] -= 1;
      const float wave = 4 * std::fabs(phase_[i] - 0.5f) - 1;
      const float back = float(length(i)) + kDrift * wave;
      const int whole = int(back);
      const float part = back - float(whole);
      const float a = lines_[i][(write_ + kSize - whole) & (kSize - 1)];
      const float b = lines_[i][(write_ + kSize - whole - 1) & (kSize - 1)];
      low_[i] += (1 - damp_) * (a + part * (b - a) - low_[i]);   // highs die first
      out[i] = low_[i] * gain_[i];
      sum += out[i];
    }
    for (int i = 0; i < kLines; ++i) lines_[i][write_] = x + out[i] - (2.f / kLines) * sum;
    write_ = (write_ + 1) & (kSize - 1);
  }

 private:
  static constexpr int kSize = 4096;
  static constexpr float kDrift = 6;
  static int length(int i) {
    static constexpr int len[kLines] = {1009, 1129, 1259, 1381, 1511, 1637, 1777, 1907,
                                        2039, 2179, 2309, 2447, 2593, 2729, 2851, 2999};
    return len[i];
  }

  std::array<std::array<float, kSize>, kLines> lines_{};
  Allpass diffuse_[4];
  float gain_[kLines] = {}, low_[kLines] = {}, phase_[kLines] = {};
  float damp_ = 0.35f;
  int write_ = 0;
};
