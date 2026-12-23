#pragma once
#include <cmath>

// Test signals. The same request always gives the same samples.
enum class Signal { Sine, Sweep, PinkNoise, Clicks };

// Writes `n` mono samples at 48 kHz, peaking at or below `level`.
inline void generate(Signal kind, float* out, int n, float level) {
  const double pi = 3.141592653589793, fs = 48000;
  unsigned state = 1;
  double b0 = 0, b1 = 0, b2 = 0;
  // Sweep: 20 Hz to 20 kHz over the whole length, an equal time per octave.
  const double seconds = n / fs, rate = std::log(1000.0) / seconds;
  for (int i = 0; i < n; ++i) {
    const double t = i / fs;
    double v = 0;
    switch (kind) {
      case Signal::Sine: v = std::sin(2 * pi * 1000 * t); break;
      case Signal::Sweep: v = std::sin(2 * pi * 20 * (std::exp(rate * t) - 1) / rate); break;
      case Signal::PinkNoise: {
        state = state * 1664525u + 1013904223u;
        const double white = double(state >> 8) / 8388608.0 - 1;
        // Paul Kellet's filter: equal energy per octave. The divisor keeps the peak under 1.
        b0 = 0.99765 * b0 + white * 0.0990460;
        b1 = 0.96300 * b1 + white * 0.2965164;
        b2 = 0.57000 * b2 + white * 1.0526913;
        v = (b0 + b1 + b2 + white * 0.1848) / 8;
        v = v > 1 ? 1 : v < -1 ? -1 : v;
        break;
      }
      // Two a second, each a single millisecond, for hearing where a sound is.
      case Signal::Clicks: v = i % 24000 < 48 ? std::sin(2 * pi * 1000 * (i % 24000) / fs) : 0; break;
    }
    out[i] = float(v) * level;
  }
}
