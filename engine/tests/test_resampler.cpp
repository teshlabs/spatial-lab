// Rate conversion against the true value of a tone, and rejection of what cannot be kept.
#include "../core/resampler.h"
#include "check.h"

static std::vector<float> convert(int inRate, double hz, int n) {
  Resampler r(inRate, 48000);
  std::vector<float> in(n), out;
  for (int i = 0; i < n; ++i) in[i] = float(0.5 * std::sin(2 * 3.141592653589793 * hz * i / inRate));
  // Uneven pieces, as a file reader would give them.
  for (int at = 0, step = 1; at < n; at += step, step = step % 997 + 101)
    r.process(&in[at], std::min(step, n - at), out);
  r.finish(out);
  return out;
}

static double errorDb(const std::vector<float>& out, double hz) {
  double error = 0, signal = 0;
  for (size_t i = 400; i + 400 < out.size(); ++i) {
    const double want = 0.5 * std::sin(2 * 3.141592653589793 * hz * i / 48000);
    error += (out[i] - want) * (out[i] - want);
    signal += want * want;
  }
  return 10 * std::log10(error / signal);
}

int main() {
  for (const int rate : {22050, 32000, 44100, 88200, 96000, 192000}) {
    for (const double hz : {100.0, 1000.0, 10000.0}) {
      if (hz > 0.4 * rate) continue;
      const double db = errorDb(convert(rate, hz, rate), hz);
      std::printf("      %6d Hz, %5.0f Hz tone: error %.1f dB\n", rate, hz, db);
      expect(db < -90, "a tone keeps its level and timing");
    }
  }
  expect(errorDb(convert(44100, 20000, 44100), 20000) < -60, "20 kHz survives from 44.1 kHz");
  near("one second of 44.1 kHz becomes one second", double(convert(44100, 100, 44100).size()), 48000, 0);
  near("odd lengths round up", double(convert(44100, 100, 1001).size()), std::ceil(1001 * 48000.0 / 44100), 0);
  double loudest = 0;
  const auto alias = convert(96000, 30000, 96000);
  for (size_t i = 400; i + 400 < alias.size(); ++i) loudest = std::max(loudest, double(std::fabs(alias[i])));
  std::printf("      30 kHz from 96 kHz leaks at %.1f dB\n", 20 * std::log10(loudest / 0.5));
  expect(loudest < 0.5 * 3.2e-5, "a tone above the new limit is removed");
  return result();
}
