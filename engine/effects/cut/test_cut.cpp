#include "../../tests/check.h"
#include "../../tests/tone.h"
#include "cut.h"

int main() {
  for (int slope = 12; slope <= 48; slope += 12) {
    auto level = [&](bool lows, float cutoff, float hz) {
      Cut c;
      c.set(48000, cutoff, slope, lows);
      return levelDb([&](float x) { return c.tick(x); }, hz);
    };
    std::printf("      %d dB per octave\n", slope);
    near("low cut at its frequency", level(true, 200, 200), -3.01, 0.02);
    near("low cut slope, per octave", level(true, 400, 200) - level(true, 400, 100), slope, 0.3);
    near("low cut passband", level(true, 100, 5000), 0, 0.01);
    near("high cut at its frequency", level(false, 2000, 2000), -3.01, 0.02);
    near("high cut passband", level(false, 5000, 100), 0, 0.01);
    expect(level(false, 1000, 4000) < -2 * slope + 1, "high cut two octaves up");
  }
  return result();
}
