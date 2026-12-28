// The gate and expander and the de-esser, through the chain that runs them.
#include <cmath>
#include <memory>
#include <vector>
#include "check.h"
#include "core/dither.h"
#include "effects/chain.h"

namespace {

constexpr double kTau = 6.283185307179586;

// Runs a tone of this level through the effect and returns the level of the last half second.
double through(const FxSlot& slot, double hz, double level, int seconds = 2, std::vector<float>* kept = nullptr) {
  auto chain = std::make_unique<Chain>();
  auto tables = std::make_unique<ChainTables>();
  chain->set(&slot, 1);
  double sum = 0;
  int counted = 0;
  float block[128];
  float* x[1] = {block};
  for (int b = 0; b < seconds * 375; ++b) {
    for (int i = 0; i < 128; ++i) block[i] = float(level * std::sin(kTau * hz * (b * 128 + i) / 48000));
    chain->process(x, 1, 128, 2, *tables);
    if (kept) kept->insert(kept->end(), block, block + 128);
    if (b < seconds * 375 - 187) continue;
    for (float v : block) sum += double(v) * v;
    counted += 128;
  }
  return std::sqrt(sum / counted);
}

double db(double v) { return 20 * std::log10(v + 1e-30); }
// A tone's change in level, peak amplitude in dBFS.
double change(const FxSlot& slot, double hz, double peakDb) {
  const double level = std::pow(10, peakDb / 20);
  return db(through(slot, hz, level) / (level / std::sqrt(2.0)));
}

FxSlot gate(float threshold, float ratio, float range, float low = 20, float high = 20000) {
  FxSlot s;
  s.type = int(Fx::Gate);
  const float p[] = {threshold, ratio, range, 1, 50, 150, low, high};
  std::copy(p, p + 8, s.p);
  return s;
}
FxSlot deesser(float hz, float threshold, float most, float listen = 0) {
  FxSlot s;
  s.type = int(Fx::DeEsser);
  const float p[] = {hz, threshold, most, listen};
  std::copy(p, p + 4, s.p);
  return s;
}

}  // namespace

int main() {
  near("over the threshold the gate leaves a tone alone, dB", change(gate(-40, 4, 40), 1000, -20), 0, 0.05);
  // 10 dB under at 4 : 1 is 30 dB of turning down.
  near("10 dB under at 1 : 4, dB", change(gate(-40, 4, 80), 1000, -50), -30, 0.6);
  near("and no further than the range", change(gate(-40, 4, 18), 1000, -50), -18, 0.1);
  near("1 : 2 is an expander", change(gate(-40, 2, 80), 1000, -50), -10, 0.3);
  near("a detector that listens above 1 kHz is not opened by a bass note", change(gate(-40, 20, 40, 1000), 60, -20), -40, 0.5);
  near("and is by a high one", change(gate(-40, 20, 40, 1000), 4000, -20), 0, 0.1);

  // With nothing to take, every sample goes through as it came.
  std::vector<float> out;
  through(deesser(6000, -10, 12), 8000, 0.05, 1, &out);
  double worst = 0;
  for (size_t i = 0; i < out.size(); ++i) worst = std::max(worst, std::fabs(out[i] - double(float(0.05 * std::sin(kTau * 8000 * double(i) / 48000)))));
  near("a quiet ess is left bit for bit", worst, 0, 0);
  expect(change(deesser(6000, -30, 12), 10000, -10) < -7, "a loud one is turned down");
  near("a loud low note is not touched, dB", change(deesser(6000, -30, 12), 200, -10), 0, 0.1);
  expect(change(deesser(6000, -30, 12, 1), 200, -10) < -40, "listening plays the band the detector hears");
  near("which passes the ess", change(deesser(6000, -30, 12, 1), 12000, -10), 0, 1);
  // As app/test/dither.test.ts has them.
  near("dither matches the app's", dither(0, 0), -0.408349082, 1e-8);
  near("at another place", dither(12345, 3), -0.237676231, 1e-8);
  near("and far in", dither(100000000, 23), 0.147811892, 1e-8);
  return result();
}
