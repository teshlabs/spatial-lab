#pragma once
#include <cmath>
#include <utility>
#include "math.h"

// Real FFT of Size points, returned as Size / 2 + 1 split real and imaginary values.
// Split arrays let the compiler vectorise the multiply in the convolvers.
template <int Size>
class Fft {
 public:
  Fft() {
    for (int i = 0; i < kHalf; ++i) {
      const double a = -2.0 * 3.141592653589793 * i / kHalf;
      const double b = -2.0 * 3.141592653589793 * i / Size;
      cos_[i] = float(std::cos(a));  sin_[i] = float(std::sin(a));
      wr_[i] = float(std::cos(b));   wi_[i] = float(std::sin(b));
      int r = 0;
      for (int bit = 1, v = i; bit < kHalf; bit <<= 1, v >>= 1) r = (r << 1) | (v & 1);
      rev_[i] = r;
    }
  }

  void forward(const float* x, float* re, float* im) const {
    // Even samples become the real part and odd ones the imaginary part of a half-size FFT.
    float zr[kHalf], zi[kHalf];
    for (int i = 0; i < kHalf; ++i) { zr[rev_[i]] = x[2 * i]; zi[rev_[i]] = x[2 * i + 1]; }
    butterflies(zr, zi);
    re[0] = zr[0] + zi[0];  im[0] = 0;
    re[kHalf] = zr[0] - zi[0];  im[kHalf] = 0;
    for (int k = 1; k < kHalf; ++k) {
      const float ar = 0.5f * (zr[k] + zr[kHalf - k]), ai = 0.5f * (zi[k] - zi[kHalf - k]);
      const float br = 0.5f * (zi[k] + zi[kHalf - k]), bi = 0.5f * (zr[kHalf - k] - zr[k]);
      re[k] = ar + wr_[k] * br - wi_[k] * bi;
      im[k] = ai + wr_[k] * bi + wi_[k] * br;
    }
  }

  // inverse(forward(x)) gives x back.
  void inverse(const float* re, const float* im, float* x) const {
    float zr[kHalf], zi[kHalf];
    for (int k = 0; k < kHalf; ++k) {
      const float ar = 0.5f * (re[k] + re[kHalf - k]), ai = 0.5f * (im[k] - im[kHalf - k]);
      const float dr = 0.5f * (re[k] - re[kHalf - k]), di = 0.5f * (im[k] + im[kHalf - k]);
      const float br = wr_[k] * dr + wi_[k] * di, bi = wr_[k] * di - wi_[k] * dr;
      // Conjugating here and after the butterflies turns the forward transform into the inverse.
      zr[rev_[k]] = ar - bi;
      zi[rev_[k]] = -(ai + br);
    }
    butterflies(zr, zi);
    const float scale = 1.f / kHalf;
    for (int i = 0; i < kHalf; ++i) { x[2 * i] = zr[i] * scale; x[2 * i + 1] = -zi[i] * scale; }
  }

 private:
  static constexpr int kHalf = Size / 2;

  void butterflies(float* zr, float* zi) const {
    for (int len = 2; len <= kHalf; len <<= 1) {
      const int half = len / 2, step = kHalf / len;
      for (int start = 0; start < kHalf; start += len)
        for (int j = 0; j < half; ++j) {
          const int a = start + j, b = a + half;
          const float c = cos_[j * step], s = sin_[j * step];
          const float tr = zr[b] * c - zi[b] * s, ti = zr[b] * s + zi[b] * c;
          zr[b] = zr[a] - tr;  zi[b] = zi[a] - ti;
          zr[a] += tr;  zi[a] += ti;
        }
    }
  }
  float cos_[kHalf], sin_[kHalf], wr_[kHalf], wi_[kHalf];
  int rev_[kHalf];
};

// The size the head filters and the field convolver work in: two blocks of 128.
constexpr int kFftSize = 256;
constexpr int kBins = kFftSize / 2 + 1;
using RealFft = Fft<kFftSize>;
