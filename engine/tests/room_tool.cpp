// Prints what each room measures, and saves nothing. tools/measure_rooms.sh runs it.
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include "room_measure.h"

int main(int argc, char** argv) {
  using namespace room_measure;
  const HeadData head(argc > 1 ? argv[1] : "D1");
  const Coherence field = diffuse(head);
  std::printf("diffuse field of the head:");
  for (int b = 0; b < kBands; ++b) std::printf(" %.0f Hz %.2f", kCentre[b], field.at(b));
  std::printf("\n");
  // Each room as name and sixteen numbers, and as one line of figures with FIGURES set.
  if (std::getenv("FIGURES")) {
    for (int a = 2; a + 16 < argc; a += 17) {
      float space[16];
      for (int i = 0; i < 16; ++i) space[i] = std::strtof(argv[a + 1 + i], nullptr);
      const float distance = std::min(10.0f, 0.8f * space[0]);
      const Response ir = respond(head, space, {20, distance}, std::max(space[6], space[7]) * 1.3 + 0.5);
      std::printf("%s %.2f %.2f %.1f %.2f\n", argv[a], distance, (decaySeconds(ir, 500) + decaySeconds(ir, 1000)) / 2,
                  (clarity(ir, 500) + clarity(ir, 1000) + clarity(ir, 2000)) / 3, width(ir));
    }
    return 0;
  }
  for (int a = 2; a + 9 < argc; a += 10) {
    float space[16] = {};
    for (int i = 0; i < 9; ++i) space[i] = std::strtof(argv[a + 1 + i], nullptr);
    space[9] = std::getenv("MODEL") ? std::strtof(std::getenv("MODEL"), nullptr) : 1;
    const double longest = std::max(space[6], space[7]) * 1.3 + 0.5;
    const float distance = std::min(10.0f, 0.8f * space[0]);
    const Response ir = respond(head, space, {20, distance}, longest);
    const Coherence late = tail(ir, std::min(0.08, 0.3 * space[7]));
    std::printf("%s, source %.1f m\n  Hz        ", argv[a], distance);
    for (int b = 0; b < kBands; ++b) std::printf("%8.0f", kCentre[b]);
    float asked[rooms::kBands];
    rooms::decays(space[6], space[7], space[8], asked);
    std::printf("\n  asked T   ");
    for (int b = 0; b < kBands; ++b) std::printf("%8.2f", asked[b + 1]);
    std::printf("\n  T30       ");
    for (int b = 0; b < kBands; ++b) std::printf("%8.2f", decaySeconds(ir, kCentre[b]));
    std::printf("\n  C80 dB    ");
    for (int b = 0; b < kBands; ++b) std::printf("%8.1f", clarity(ir, kCentre[b]));
    // Barron's revised theory, against the direct sound at this distance.
    const double volume = double(space[0] + space[1]) * (space[2] + space[3]) * (space[4] + space[5]);
    std::printf("\n  Barron C80");
    for (int b = 0; b < kBands; ++b) {
      const double t = asked[b + 1];
      const double rev = 31200 * t / volume * std::exp(-0.04 * distance / t), late = rev * std::exp(-1.11 / t);
      std::printf("%8.1f", 10 * std::log10((100.0 / (distance * distance) + rev - late) / late));
    }
    std::printf("\n  coherence ");
    for (int b = 0; b < kBands; ++b) std::printf("%8.2f", late.at(b));
    std::printf("\n");
  }
  return 0;
}
