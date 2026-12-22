#pragma once
#include "../core/math.h"


// direction -> 16 gains (3rd order, ACN order, SN3D scale).
// az: + is left, el: + is up, in radians. Matches the open renderer's filters.
inline void encode3(float az, float el, float g[16]) {
  const float x = std::cos(az) * std::cos(el), y = std::sin(az) * std::cos(el), z = std::sin(el);
  const float a = std::sqrt(3.f), b = std::sqrt(5.f / 8.f), c = std::sqrt(15.f), d = std::sqrt(3.f / 8.f);
  g[0] = 1;  g[1] = y;  g[2] = z;  g[3] = x;
  g[4] = a * x * y;  g[5] = a * y * z;  g[6] = 0.5f * (3 * z * z - 1);
  g[7] = a * x * z;  g[8] = 0.5f * a * (x * x - y * y);
  g[9] = b * y * (3 * x * x - y * y);  g[10] = c * x * y * z;
  g[11] = d * y * (5 * z * z - 1);  g[12] = 0.5f * z * (5 * z * z - 3);
  g[13] = d * x * (5 * z * z - 1);  g[14] = 0.5f * c * z * (x * x - y * y);
  g[15] = b * x * (x * x - 3 * y * y);
}

// glide every gain across the block, so movement is continuous.
inline void addToBus(const float* in, int n, float now[16], const float target[16], float* bus[16]) {
  for (int h = 0; h < 16; ++h) {
    const float step = (target[h] - now[h]) / n;
    for (int i = 0; i < n; ++i) bus[h][i] += in[i] * (now[h] + step * (i + 1));
    now[h] = target[h];
  }
}
