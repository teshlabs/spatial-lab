#pragma once
#include <cmath>

// Level, in dB, that a processor adds to a steady sine, measured after it has settled.
template <class F>
double levelDb(F process, float hz) {
  double energy = 0;
  const int n = 96000;
  for (int i = 0; i < n; ++i) {
    const double y = process(0.1f * float(std::sin(2 * 3.141592653589793 * hz * i / 48000.0)));
    if (i >= n / 2) energy += y * y;
  }
  return 10 * std::log10(energy / (n / 2) / 0.005);
}
