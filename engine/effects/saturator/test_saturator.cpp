#include <algorithm>
#include <vector>
#include "../../tests/check.h"
#include "oversample.h"
#include "saturator.h"

static const Oversampled::Filters filters;

// Energy below `top` that is not at a multiple of 5 kHz, against the energy that is, in dB.
static double folded(const std::vector<float>& y, int top) {
  double wanted = 0, unwanted = 0;
  for (int hz = 500; hz < 24000; hz += 500) {
    double re = 0, im = 0;
    for (int i = 0; i < 48000; ++i) {
      const double a = 2 * 3.141592653589793 * hz * i / 48000.0;
      re += y[y.size() - 48000 + i] * std::cos(a);
      im += y[y.size() - 48000 + i] * std::sin(a);
    }
    if (hz % 5000 == 0) wanted += re * re + im * im;
    else if (hz < top) unwanted += re * re + im * im;
  }
  return 10 * std::log10(unwanted / wanted);
}

int main() {
  auto run = [](int factor, int top) {
    Saturator curve;
    Oversampled over;
    std::vector<float> y;
    for (int i = 0; i < 96000; ++i) {
      const float x = 0.9f * float(std::sin(2 * 3.141592653589793 * 5000 * i / 48000.0));
      if (factor == 1) y.push_back(float(std::tanh(4 * x)));
      else y.push_back(over.tick(filters, factor, x, [&](float v) { return curve.tick(v, 4); }));
    }
    return folded(y, top);
  };
  const double plain = run(1, 20000), two = run(2, 20000), four = run(4, 20000);
  std::printf("      folded back below 20 kHz: plain %.1f dB, 2x %.1f dB, 4x %.1f dB\n", plain, two, four);
  std::printf("      with 20-24 kHz included: 2x %.1f dB, 4x %.1f dB\n", run(2, 24000), run(4, 24000));
  expect(two < plain - 30, "twice the rate with ADAA folds back far less");
  expect(four < two - 6, "four times folds back less again");

  for (int factor : {2, 4}) {
    Oversampled over;
    int peakAt = 0;
    float peak = 0;
    for (int i = 0; i < 200; ++i) {
      const float y = over.tick(filters, factor, i == 0 ? 1.f : 0.f, [](float v) { return v; });
      if (std::fabs(y) > peak) { peak = std::fabs(y); peakAt = i; }
    }
    near("delay in samples", peakAt, Oversampled::kLatency, 0);
    Oversampled flat;
    double energy = 0;
    for (int i = 0; i < 48000; ++i) {
      const float x = float(std::sin(2 * 3.141592653589793 * 15000 * i / 48000.0));
      const float y = flat.tick(filters, factor, x, [](float v) { return v; });
      if (i >= 24000) energy += double(y) * y;
    }
    near("15 kHz passes through, dB", 10 * std::log10(energy / 12000), 0, 0.2);
  }
  return result();
}
