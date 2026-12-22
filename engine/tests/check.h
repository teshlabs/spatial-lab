#pragma once
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <string>
#include <vector>

inline int failures = 0;

inline void expect(bool ok, const char* what) {
  std::printf("%s  %s\n", ok ? "ok  " : "FAIL", what);
  failures += !ok;
}

inline void near(const char* what, double got, double want, double tol) {
  const bool ok = std::fabs(got - want) <= tol;
  std::printf("%s  %s: %.4f (want %.4f)\n", ok ? "ok  " : "FAIL", what, got, want);
  failures += !ok;
}

inline int result() {
  std::printf(failures ? "%d failed\n" : "all passed\n", failures);
  return failures != 0;
}

// The same noise on every run and every platform.
struct Noise {
  unsigned state = 1;
  float next() {
    state = state * 1664525u + 1013904223u;
    return float(state >> 8) / 8388608.f - 1.f;
  }
};
