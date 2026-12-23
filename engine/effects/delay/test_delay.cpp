#include <memory>
#include <vector>
#include "../../tests/check.h"
#include "spatial_delay.h"

int main() {
  auto d = std::make_unique<SpatialDelay>();
  const int gap = 4800;
  std::vector<float> echo[SpatialDelay::kEchoes];
  for (int b = 0; b < 240; ++b) {
    float in[128] = {}, out[SpatialDelay::kEchoes][128];
    if (b == 0) in[0] = 1;
    d->process(in, 128, gap, 6000, out);
    for (int k = 0; k < SpatialDelay::kEchoes; ++k) echo[k].insert(echo[k].end(), out[k], out[k] + 128);
  }
  double previous = 1;
  for (int k = 0; k < SpatialDelay::kEchoes; ++k) {
    int first = 0;
    while (first < int(echo[k].size()) && std::fabs(echo[k][first]) < 1e-4f) ++first;
    near("echo arrives on time", first, (k + 1) * gap, 0);
    expect(echo[k][first] < previous, "and is duller than the one before");
    previous = echo[k][first];
  }
  return result();
}
