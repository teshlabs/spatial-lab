#include <memory>
#include <vector>
#include "../../tests/check.h"
#include "room_reverb.h"

int main() {
  for (const float seconds : {0.6f, 2.0f}) {
    auto r = std::make_unique<RoomReverb>();
    r->set(seconds, 0);
    const int n = int(48000 * seconds * 2);
    std::vector<double> energy(n);
    double together = 0, left = 0, right = 0;
    for (int i = 0; i < n; ++i) {
      float out[16];
      r->tick(i == 0 ? 1.f : 0.f, out);
      for (float v : out) energy[i] += double(v) * v;
      together += double(out[0]) * out[5];
      left += double(out[0]) * out[0];
      right += double(out[5]) * out[5];
    }
    for (int i = n - 2; i >= 0; --i) energy[i] += energy[i + 1];
    int from = 0, to = 0;
    for (int i = 0; i < n && !to; ++i) {
      const double db = 10 * std::log10(energy[i] / energy[0]);
      if (!from && db < -5) from = i;
      if (db < -35) to = i;
    }
    // Drifting lines lose a little treble, so the tail is allowed to be slightly short.
    near("decay time as set, seconds", (to - from) / 48000.0 * 2, seconds, seconds * 0.12);
    expect(std::fabs(together) / std::sqrt(left * right) < 0.2, "lines heard from different places differ");
  }
  return result();
}
