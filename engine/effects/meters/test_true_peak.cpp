#include <vector>
#include "../../tests/check.h"
#include "true_peak.h"

int main() {
  // A quarter of the sample rate, sampled 45 degrees off its crests.
  std::vector<float> x(4800);
  float highest = 0;
  for (size_t i = 0; i < x.size(); ++i) {
    x[i] = float(std::sin(3.141592653589793 * (0.5 * double(i) + 0.25)));
    highest = std::max(highest, std::fabs(x[i]));
  }
  TruePeak meter;
  meter.push(x.data(), int(x.size()));
  near("samples stop 3 dB short, dB", 20 * std::log10(highest), -3.01, 0.01);
  near("the true peak is full scale, dB", 20 * std::log10(meter.take()), 0, 0.1);
  near("taking it starts again", meter.take(), 0, 0);
  return result();
}
