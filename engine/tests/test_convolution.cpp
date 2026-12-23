// The partitioned convolver against plain convolution, with the real 8192-tap filters.
#include <memory>
#include "../space/convolver.h"
#include "filters.h"

int main() {
  const Filters f;
  RealFft fft;
  auto convolver = std::make_unique<FieldConvolver>(8192);
  for (int c = 0; c < kField; ++c) {
    convolver->setFilter(fft, 0, c, 0, &f.ambientL[size_t(c) * 8192], 8192);
    convolver->setFilter(fft, 0, c, 1, &f.ambientR[size_t(c) * 8192], 8192);
  }
  // Noise in all 16 channels for longer than the filter, so every partition is used.
  const int blocks = 100, n = blocks * kBlock;
  Noise noise;
  std::vector<float> in(size_t(n) * kField);
  for (float& v : in) v = 0.05f * noise.next();

  std::vector<float> fast[2] = {std::vector<float>(n), std::vector<float>(n)};
  static float field[kField][kBlock];
  for (int b = 0; b < blocks; ++b) {
    for (int c = 0; c < kField; ++c)
      for (int i = 0; i < kBlock; ++i) field[c][i] = in[size_t(c) * n + b * kBlock + i];
    convolver->push(fft, field);
    float spectrum[2][2 * kPadded] = {};
    convolver->accumulate(0, spectrum, convolver->partitions());
    for (int ear = 0; ear < 2; ++ear) {
      float time[kFftSize];
      fft.inverse(spectrum[ear], spectrum[ear] + kPadded, time);
      for (int i = 0; i < kBlock; ++i) fast[ear][b * kBlock + i] = time[kBlock + i];
    }
  }

  for (int ear = 0; ear < 2; ++ear) {
    const auto& taps = ear == 0 ? f.ambientL : f.ambientR;
    double error = 0, signal = 0;
    // Every 7th sample is enough to catch any mistake and keeps the test quick.
    for (int i = 0; i < n; i += 7) {
      double sum = 0;
      for (int c = 0; c < kField; ++c)
        for (int k = 0; k < 8192 && k <= i; ++k)
          sum += double(in[size_t(c) * n + i - k]) * taps[size_t(c) * 8192 + k];
      error += (sum - fast[ear][i]) * (sum - fast[ear][i]);
      signal += sum * sum;
    }
    const double db = 10 * std::log10(error / signal);
    std::printf("      ear %d: error %.1f dB below the signal\n", ear, -db);
    expect(db < -110, "matches plain convolution");
  }
  return result();
}
