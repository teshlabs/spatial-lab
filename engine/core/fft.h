#pragma once
#include <cmath>
#include <cstring>
#include <utility>
#include "math.h"
#include "simd.h"

// Real FFT of Size points (a power of two, 16 or more), returned as Size / 2 + 1 split real and
// imaginary values. Split arrays let the multiply in the convolvers run four bins at a time, and
// the butterflies here do the same: the transform is a large part of what every voice costs.
template <int Size>
class Fft {
 public:
  Fft() {
    for (int i = 0; i < kHalf; ++i) {
      int r = 0;
      for (int bit = 1, v = i; bit < kHalf; bit <<= 1, v >>= 1) r = (r << 1) | (v & 1);
      rev_[i] = r;
    }
    // The twiddles of each stage one after another, so that four are loaded at once.
    int at = 0;
    for (int len = 8; len <= kHalf; len <<= 1)
      for (int j = 0; j < len / 2; ++j, ++at) {
        const double a = -2.0 * 3.141592653589793 * j / len;
        cos_[at] = float(std::cos(a));
        sin_[at] = float(std::sin(a));
      }
    for (int k = 0; k < kHalf; ++k) {
      const double b = -2.0 * 3.141592653589793 * k / Size;
      wr_[k] = float(std::cos(b));
      wi_[k] = float(std::sin(b));
    }
  }

  void forward(const float* x, float* re, float* im) const {
    // Even samples become the real part and odd ones the imaginary part of a half-size FFT.
    float zr[kHalf], zi[kHalf];
    for (int i = 0; i < kHalf; ++i) { zr[rev_[i]] = x[2 * i]; zi[rev_[i]] = x[2 * i + 1]; }
    butterflies(zr, zi);
    re[0] = zr[0] + zi[0];  im[0] = 0;
    re[kHalf] = zr[0] - zi[0];  im[kHalf] = 0;
    int k = 1;
    for (; k + 4 <= kHalf; k += 4) {
      const F4 r = load4(zr + k), i = load4(zi + k);
      const F4 rm = reverse4(load4(zr + kHalf - k - 3)), im2 = reverse4(load4(zi + kHalf - k - 3));
      const F4 ar = 0.5f * (r + rm), ai = 0.5f * (i - im2);
      const F4 br = 0.5f * (i + im2), bi = 0.5f * (rm - r);
      const F4 c = load4(wr_ + k), s = load4(wi_ + k);
      store4(re + k, ar + c * br - s * bi);
      store4(im + k, ai + c * bi + s * br);
    }
    for (; k < kHalf; ++k) {
      const float ar = 0.5f * (zr[k] + zr[kHalf - k]), ai = 0.5f * (zi[k] - zi[kHalf - k]);
      const float br = 0.5f * (zi[k] + zi[kHalf - k]), bi = 0.5f * (zr[kHalf - k] - zr[k]);
      re[k] = ar + wr_[k] * br - wi_[k] * bi;
      im[k] = ai + wr_[k] * bi + wi_[k] * br;
    }
  }

  // inverse(forward(x)) gives x back.
  void inverse(const float* re, const float* im, float* x) const {
    float zr[kHalf], zi[kHalf];
    // Conjugating here and after the butterflies turns the forward transform into the inverse.
    const auto unpack = [&](int k) {
      const float ar = 0.5f * (re[k] + re[kHalf - k]), ai = 0.5f * (im[k] - im[kHalf - k]);
      const float dr = 0.5f * (re[k] - re[kHalf - k]), di = 0.5f * (im[k] + im[kHalf - k]);
      const float br = wr_[k] * dr + wi_[k] * di, bi = wr_[k] * di - wi_[k] * dr;
      zr[rev_[k]] = ar - bi;
      zi[rev_[k]] = -(ai + br);
    };
    int k = 0;
    for (; k + 4 <= kHalf; k += 4) {
      const F4 r = load4(re + k), i = load4(im + k);
      const F4 rm = reverse4(load4(re + kHalf - k - 3)), imm = reverse4(load4(im + kHalf - k - 3));
      const F4 ar = 0.5f * (r + rm), ai = 0.5f * (i - imm);
      const F4 dr = 0.5f * (r - rm), di = 0.5f * (i + imm);
      const F4 c = load4(wr_ + k), s = load4(wi_ + k);
      const F4 br = c * dr + s * di, bi = c * di - s * dr;
      float a[4], b[4];
      store4(a, ar - bi);
      store4(b, -(ai + br));
      for (int n = 0; n < 4; ++n) zr[rev_[k + n]] = a[n], zi[rev_[k + n]] = b[n];
    }
    for (; k < kHalf; ++k) unpack(k);
    butterflies(zr, zi);
    const F4 scale = splat4(1.f / kHalf);
    for (int i = 0; i < kHalf; i += 4) {
      const F4 r = load4(zr + i) * scale, q = -(load4(zi + i) * scale);
      store4(x + 2 * i, lower(r, q));
      store4(x + 2 * i + 4, upper(r, q));
    }
  }

 private:
  static constexpr int kHalf = Size / 2;
  static_assert(Size >= 16 && (Size & (Size - 1)) == 0, "a power of two, 16 or more");

  void butterflies(float* zr, float* zi) const {
    // The first two stages need no multiplication.
    for (int i = 0; i < kHalf; i += 4) {
      const float r0 = zr[i] + zr[i + 1], r1 = zr[i] - zr[i + 1], r2 = zr[i + 2] + zr[i + 3], r3 = zr[i + 2] - zr[i + 3];
      const float i0 = zi[i] + zi[i + 1], i1 = zi[i] - zi[i + 1], i2 = zi[i + 2] + zi[i + 3], i3 = zi[i + 2] - zi[i + 3];
      zr[i] = r0 + r2;      zi[i] = i0 + i2;
      zr[i + 1] = r1 + i3;  zi[i + 1] = i1 - r3;
      zr[i + 2] = r0 - r2;  zi[i + 2] = i0 - i2;
      zr[i + 3] = r1 - i3;  zi[i + 3] = i1 + r3;
    }
    int at = 0;
    for (int len = 8; len <= kHalf; len <<= 1) {
      const int half = len / 2;
      for (int start = 0; start < kHalf; start += len)
        for (int j = 0; j < half; j += 4) {
          float* ar = zr + start + j;
          float* ai = zi + start + j;
          const F4 c = load4(cos_ + at + j), s = load4(sin_ + at + j);
          const F4 br = load4(ar + half), bi = load4(ai + half);
          const F4 tr = br * c - bi * s, ti = br * s + bi * c;
          const F4 r = load4(ar), i = load4(ai);
          store4(ar + half, r - tr);
          store4(ai + half, i - ti);
          store4(ar, r + tr);
          store4(ai, i + ti);
        }
      at += half;
    }
  }

  float cos_[kHalf] = {}, sin_[kHalf] = {}, wr_[kHalf], wi_[kHalf];
  int rev_[kHalf];
};

// The size the head filters and the field convolver work in: two blocks of 128.
constexpr int kFftSize = 256;
constexpr int kBins = kFftSize / 2 + 1;
using RealFft = Fft<kFftSize>;
