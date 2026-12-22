#pragma once
#include <vector>
#include "../../core/math.h"


// 16-line reverb. Each line comes out of its own direction in space.
struct SpaceReverb {
  static constexpr int N = 16;
  std::vector<float> line[N];  int pos[N] = {};  float g[N], lp[N] = {}, damp = 0.25f;
  void set(float fs, float rt60) {
    static const int len[N] = {1009,1129,1259,1381,1511,1637,1777,1907,2039,2179,2309,2447,2593,2729,2851,2999};
    for (int i = 0; i < N; ++i) {
      line[i].assign(len[i], 0.f);
      g[i] = std::pow(10.f, -3.f * len[i] / (fs * rt60));   // 60 dB down after rt60 seconds
    }
  }
  void tick(float in, float out[N]) {
    float sum = 0;
    for (int i = 0; i < N; ++i) {
      lp[i] += (1 - damp) * (line[i][pos[i]] - lp[i]);      // highs die first, like a real room
      out[i] = lp[i] * g[i];  sum += out[i];
    }
    for (int i = 0; i < N; ++i) {
      line[i][pos[i]] = in + out[i] - (2.f / N) * sum;      // lossless mixing matrix
      if (++pos[i] == (int)line[i].size()) pos[i] = 0;
    }
  }
};
