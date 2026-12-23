#include <algorithm>
#include <vector>
#include "../../tests/check.h"
#include "oversample.h"
#include "saturator.h"

static const Oversampled::Filters filters;
static const Saturator::Table table;
static constexpr double kPi2 = 6.283185307179586;

// Energy below `top` that is not at a multiple of 5 kHz, against the energy that is, in dB.
static double folded(const std::vector<float>& y, int top) {
  double wanted = 0, unwanted = 0;
  for (int hz = 500; hz < 24000; hz += 500) {
    double re = 0, im = 0;
    for (int i = 0; i < 48000; ++i) {
      const double a = kPi2 * hz * i / 48000.0;
      re += y[y.size() - 48000 + i] * std::cos(a);
      im += y[y.size() - 48000 + i] * std::sin(a);
    }
    if (hz % 5000 == 0) wanted += re * re + im * im;
    else if (hz < top) unwanted += re * re + im * im;
  }
  return 10 * std::log10(unwanted / wanted);
}

int main() {
  // The curve's tables against the functions they stand for.
  double worstValue = 0, worstSlope = 0;
  for (double x = -20; x <= 20; x += 0.00137) {
    const double exact = std::fabs(x) + std::log1p(std::exp(-2 * std::fabs(x))) - std::log(2.0);
    worstValue = std::max(worstValue, std::fabs(table.logCosh(x) - exact));
    worstSlope = std::max(worstSlope, std::fabs(table.tanh(x) - std::tanh(x)));
  }
  near("log cosh from the table, worst error", worstValue, 0, 1e-7);
  near("tanh from the table, worst error", worstSlope, 0, 2e-6);

  // A 5 kHz tone driven by 12 dB, as the earlier linear-phase oversampler was measured. It
  // folded back -84.1 dB below 20 kHz at 2x and -102.9 dB at 4x, and -54.7 and -54.1 dB
  // counting up to 24 kHz.
  auto run = [](int factor, int top) {
    Saturator curve;
    Oversampled over;
    std::vector<float> y;
    for (int i = 0; i < 96000; ++i) {
      const float x = 0.9f * float(std::sin(kPi2 * 5000 * i / 48000.0));
      if (factor == 1) y.push_back(float(std::tanh(4 * x)));
      else y.push_back(over.tick(filters, factor, x, [&](float v) { return curve.tick(table, v, 4); }));
    }
    return folded(y, top);
  };
  const double plain = run(1, 20000), two = run(2, 20000), four = run(4, 20000);
  const double twoAll = run(2, 24000), fourAll = run(4, 24000);
  std::printf("      folded back below 20 kHz: plain %.1f dB, 2x %.1f dB, 4x %.1f dB\n", plain, two, four);
  std::printf("      with 20-24 kHz included: 2x %.1f dB, 4x %.1f dB\n", twoAll, fourAll);
  expect(two < -84.0 && twoAll < -54.7, "twice the rate folds back no more than the linear-phase filters did");
  expect(four < -102.9 && fourAll < -54.1, "and neither does four times");

  for (int factor : {2, 4}) {
    // With a straight line for a curve: how late a low tone comes out, and how flat the band is.
    Oversampled over;
    double re = 0, im = 0;
    for (int i = 0; i < 96000; ++i) {
      const double a = kPi2 * 100 * i / 48000.0;
      const float y = over.tick(filters, factor, float(std::sin(a)), [](float v) { return v; });
      if (i >= 48000) {
        re += y * std::cos(a);
        im += y * std::sin(a);
      }
    }
    const double late = -std::atan2(re, im) / (kPi2 * 100 / 48000.0);
    // The anti-aliasing adds half a step at the higher rate to what the filters give.
    near("delay of a low tone, samples", late + 0.5 / factor, Oversampled::latency(factor), 0.4);
    for (double hz : {1000.0, 15000.0, 20000.0}) {
      Oversampled flat;
      double energy = 0;
      for (int i = 0; i < 48000; ++i) {
        const float y = flat.tick(filters, factor, float(std::sin(kPi2 * hz * i / 48000.0)), [](float v) { return v; });
        if (i >= 24000) energy += double(y) * y;
      }
      near("level through the filters, dB", 10 * std::log10(energy / 12000), 0, 0.05);
    }
  }
  return result();
}
