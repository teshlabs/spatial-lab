// The limiter holds the true peak, leaves quiet sound alone and never passes bad values.
#include <algorithm>
#include <memory>
#include "../core/limiter.h"
#include "check.h"

// A much finer peak meter than the one under test: 16 points per sample, 128 taps.
static double truePeak(const std::vector<float>& x) {
  double peak = 0;
  for (int n = 64; n < int(x.size()) - 64; ++n)
    for (int p = 0; p < 16; ++p) {
      double v = 0;
      for (int i = -63; i <= 64; ++i) {
        const double t = i - p / 16.0;
        const double s = t == 0 ? 1 : std::sin(3.141592653589793 * t) / (3.141592653589793 * t);
        v += x[n + i] * s * (0.5 + 0.5 * std::cos(3.141592653589793 * t / 65));
      }
      peak = std::max(peak, std::fabs(v));
    }
  return 20 * std::log10(peak);
}

static std::vector<float> run(std::vector<float> in) {
  auto limiter = std::make_unique<Limiter>();
  std::vector<float> right = in;
  for (size_t i = 0; i < in.size(); i += 128)
    limiter->process(&in[i], &right[i], int(std::min<size_t>(128, in.size() - i)));
  return in;
}

int main() {
  const int n = 24000;
  // A tone at a quarter of the sample rate, sampled away from its crests: the samples
  // read 3 dB under the real peak.
  std::vector<float> between(n);
  for (int i = 0; i < n; ++i) between[i] = 1.2f * float(std::sin(3.141592653589793 * (i / 2.0 + 0.25)));
  expect(truePeak(run(between)) <= -1.0, "peaks between samples stay under -1 dBTP");

  // Noise with a sudden 32 dB step up. Music has little near half the sample rate, so the
  // promise there is -1 dBTP. Flat noise to the very top is the worst case for any detector.
  Noise noise;
  std::vector<float> flat(n), soft(n);
  for (int i = 0; i < n; ++i) flat[i] = noise.next() * (i > 5000 && i < 15000 ? 4.f : 0.1f);
  float low = 0;
  for (int i = 0; i < n; ++i) soft[i] = 3 * (low += 0.3f * (flat[i] - low));
  const double softPeak = truePeak(run(soft)), flatPeak = truePeak(run(flat));
  std::printf("      overload comes out at %.2f dBTP (soft top) and %.2f dBTP (flat)\n", softPeak, flatPeak);
  expect(softPeak <= -1.0, "an overload stays under -1 dBTP");
  expect(flatPeak <= -0.8, "even flat noise stays under -0.8 dBTP");

  std::vector<float> quiet(n);
  for (int i = 0; i < n; ++i) quiet[i] = 0.25f * noise.next();
  const auto out = run(quiet);
  double worst = 0;
  for (int i = Limiter::kLatency; i < n; ++i)
    worst = std::max(worst, double(std::fabs(out[i] - quiet[i - Limiter::kLatency])));
  near("quiet sound only comes out later", worst, 0, 1e-7);

  std::vector<float> bad(1024, 0.1f);
  bad[10] = std::nanf(""); bad[20] = INFINITY; bad[30] = -INFINITY;
  bool finite = true;
  for (float v : run(bad)) finite = finite && std::fabs(v) <= 1;
  expect(finite, "NaN and infinity never reach the output");
  return result();
}
