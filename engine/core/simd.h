#pragma once
#include <cstring>

// Four floats at a time in the compiler's own vector type, which becomes SSE, NEON or
// WebAssembly SIMD without any code for each.
typedef float F4 __attribute__((vector_size(16)));

inline F4 load4(const float* p) {
  F4 v;
  std::memcpy(&v, p, sizeof v);
  return v;
}
inline void store4(float* p, F4 v) { std::memcpy(p, &v, sizeof v); }
inline F4 splat4(float x) { return F4{x, x, x, x}; }
inline F4 reverse4(F4 v) { return __builtin_shufflevector(v, v, 3, 2, 1, 0); }
// The first and last two of a and b, alternating.
inline F4 lower(F4 a, F4 b) { return __builtin_shufflevector(a, b, 0, 4, 1, 5); }
inline F4 upper(F4 a, F4 b) { return __builtin_shufflevector(a, b, 2, 6, 3, 7); }
