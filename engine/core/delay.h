#pragma once

// Fixed ring buffer for short delays. Size must be a power of two larger than the longest delay.
template <int Size>
struct DelayLine {
  static_assert((Size & (Size - 1)) == 0, "size must be a power of two");
  float data[Size] = {};
  int write = 0;
  void push(float x) { data[write] = x; write = (write + 1) & (Size - 1); }
  // read(0) is the sample pushed last.
  float read(int delay) const { return data[(write - 1 - delay + Size) & (Size - 1)]; }
  void clear() { for (float& v : data) v = 0; write = 0; }
};
