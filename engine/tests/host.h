#pragma once
#include <algorithm>
#include "../engine.h"

// Feeds a sound as the app does: as far ahead of the song time as its effects make it late,
// priming them with what that skips. `fed` is how far ahead the sound was last fed, and
// sample(channel, i) is the sound at song position i.
template <class F>
void feed(Engine& e, int index, int channels, int at, int& fed, F sample) {
  const int lead = e.lead(index);
  while (fed < lead) {
    const int n = std::min(int(kBlock), lead - fed);
    for (int c = 0; c < channels; ++c)
      for (int i = 0; i < n; ++i) e.input(index, c)[i] = sample(c, at + fed + i);
    e.runInserts(index, n);
    fed += n;
  }
  fed = lead;
  for (int c = 0; c < channels; ++c)
    for (int i = 0; i < kBlock; ++i) e.input(index, c)[i] = sample(c, at + lead + i);
}
