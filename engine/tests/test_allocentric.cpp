// The Cartesian panner against the EBU ADM Renderer's gains (engine/tests/data/panner.txt, made
// by tools/check_panner.py --golden), and that nothing in it allocates.
#include <cmath>
#include <cstdlib>
#include <fstream>
#include <new>
#include <sstream>
#include <string>
#include "check.h"
#include "panner_case.h"

static long allocations = 0;
static bool counting = false;
void* operator new(size_t n) {
  if (counting) ++allocations;
  if (void* p = std::malloc(n ? n : 1)) return p;
  throw std::bad_alloc();
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, size_t) noexcept { std::free(p); }

int main() {
  std::ifstream file(GOLDEN);
  std::string line;
  std::vector<double> ours;
  double worst = 0;
  int cases = 0;
  while (std::getline(file, line)) {
    std::istringstream in(line);
    if (!pannerCase(in, ours)) break;
    for (const double g : ours) {
      double theirs = 0;
      in >> theirs;
      if (g > 1e-3 || theirs > 1e-3)
        worst = std::max(worst, std::fabs(20 * std::log10(std::max(g, 1e-6) / std::max(theirs, 1e-6))));
    }
    ++cases;
  }
  expect(cases > 1400, "the cases are there");
  near("the furthest a gain is from ear's, in dB", worst, 0, 0.1);

  allocentric::Position at[12] = {{-1, 1, 0}, {1, 1, 0}, {0, 1, 0}, {-1, -1, 0}, {1, -1, 0}, {-1, 0, 0},
                                  {1, 0, 0},  {-1, 1, 1}, {1, 1, 1}, {-1, -1, 1}, {1, -1, 1}, {0, 0, 1}};
  double out[12];
  counting = true;
  allocentric::gains(at, 12, nullptr, {0.3, 0.2, 0.4}, 0.5, 0.5, 0.5, out);
  counting = false;
  expect(allocations == 0, "panning a sound with a size allocates nothing");
  return result();
}
