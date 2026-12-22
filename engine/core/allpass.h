#pragma once
#include "delay.h"

// Schroeder all-pass: keeps the level at every frequency and scrambles the timing.
// Chains with different delays make two copies of a mono sound that the ears hear as wide.
struct Allpass {
  DelayLine<1024> line;
  int delay = 113;
  float g = 0.6f;
  float tick(float x) {
    const float old = line.read(delay - 1);
    const float v = x + g * old;
    line.push(v);
    return old - g * v;
  }
};
