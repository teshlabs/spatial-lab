#include <algorithm>
#include <vector>
#include "../../tests/check.h"
#include "generator.h"

static int crossings(const std::vector<float>& x, int from, int n) {
  int count = 0;
  for (int i = from + 1; i < from + n; ++i) count += x[i - 1] < 0 && x[i] >= 0;
  return count;
}

int main() {
  std::vector<float> x(48000 * 10);
  for (const Signal s : {Signal::Sine, Signal::Sweep, Signal::PinkNoise, Signal::Clicks}) {
    generate(s, x.data(), int(x.size()), 0.5f);
    float peak = 0;
    for (float v : x) peak = std::max(peak, std::fabs(v));
    expect(peak <= 0.5f && peak > 0.2f, "stays under the level asked for");
  }
  generate(Signal::Sine, x.data(), int(x.size()), 1);
  near("sine at 1 kHz", crossings(x, 0, 48000), 1000, 1);
  generate(Signal::Sweep, x.data(), int(x.size()), 1);
  near("sweep starts near 20 Hz", crossings(x, 0, 4800), 2, 1);
  near("and ends near 20 kHz", crossings(x, int(x.size()) - 480, 480), 197, 6);

  // Pink noise falls 3 dB per octave: compare the energy a filter passes around 500 and 4000 Hz.
  generate(Signal::PinkNoise, x.data(), int(x.size()), 1);
  auto density = [&](double hz) {
    double total = 0;
    for (int f = 0; f < 40; ++f) {
      const double w = 2 * 3.141592653589793 * (hz + f * 3) / 48000;
      for (int at = 0; at + 4800 <= int(x.size()); at += 4800) {
        double re = 0, im = 0;
        for (int i = 0; i < 4800; ++i) { re += x[at + i] * std::cos(w * i); im += x[at + i] * std::sin(w * i); }
        total += re * re + im * im;
      }
    }
    return 10 * std::log10(total);
  };
  near("pink noise drops 9 dB over three octaves", density(500) - density(4000), 9, 1.5);
  return result();
}
