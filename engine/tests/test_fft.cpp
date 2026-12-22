// The FFT against the textbook sum, and there and back.
#include "../core/fft.h"
#include "check.h"

int main() {
  RealFft fft;
  Noise noise;
  float x[kFftSize], back[kFftSize], re[kBins], im[kBins];
  for (float& v : x) v = noise.next();
  fft.forward(x, re, im);
  double worst = 0;
  for (int k = 0; k < kBins; ++k) {
    double sr = 0, si = 0;
    for (int n = 0; n < kFftSize; ++n) {
      const double a = -2 * 3.141592653589793 * k * n / kFftSize;
      sr += x[n] * std::cos(a);
      si += x[n] * std::sin(a);
    }
    worst = std::max(worst, std::max(std::fabs(sr - re[k]), std::fabs(si - im[k])));
  }
  near("largest difference from the direct sum", worst, 0, 1e-4);
  fft.inverse(re, im, back);
  worst = 0;
  for (int n = 0; n < kFftSize; ++n) worst = std::max(worst, double(std::fabs(back[n] - x[n])));
  near("largest difference there and back", worst, 0, 1e-6);
  return result();
}
