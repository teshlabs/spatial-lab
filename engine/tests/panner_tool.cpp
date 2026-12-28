// Answers tools/check_panner.py's questions, one a line, for the dense comparison with ear.
#include <cstdio>
#include <iostream>
#include <string>
#include "panner_case.h"

int main() {
  std::vector<double> gains;
  while (pannerCase(std::cin, gains)) {
    for (double g : gains) std::printf("%.9g ", g);
    std::printf("\n");
  }
  return 0;
}
