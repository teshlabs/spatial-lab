#include "../../tests/check.h"
#include "../../tests/tone.h"
#include "eq.h"

int main() {
  auto level = [](float lowDb, float midDb, float dipDb, float highDb, float hz) {
    Eq eq;
    eq.set(48000, 120, lowDb, 1000, 1, midDb, 3000, 2, dipDb, 8000, highDb);
    return levelDb([&](float x) { return eq.tick(x); }, hz);
  };
  near("flat when every band is at zero", level(0, 0, 0, 0, 700), 0, 0.001);
  near("low shelf well below its corner", level(9, 0, 0, 0, 20), 9, 0.1);
  near("low shelf well above it", level(9, 0, 0, 0, 4000), 0, 0.05);
  near("mid bell at its centre", level(0, 6, 0, 0, 1000), 6, 0.02);
  near("second bell at its centre", level(0, 0, -12, 0, 3000), -12, 0.02);
  near("high shelf well above its corner", level(0, 0, 0, -8, 20000), -8, 0.1);
  near("high shelf well below it", level(0, 0, 0, -8, 500), 0, 0.05);
  return result();
}
