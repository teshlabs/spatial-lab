#pragma once
#include <algorithm>
#include <cmath>
#include <numeric>
#include <vector>

// Streaming sample rate converter for import: a windowed-sinc filter at every phase of the
// rate ratio. Flat to 20 kHz from 44.1 kHz, with images and aliases below -90 dB.
// Output sample n sits exactly at input time n * in / out, so files stay lined up.
class Resampler {
 public:
  Resampler(int inRate, int outRate) {
    const int common = std::gcd(inRate, outRate);
    up_ = outRate / common;
    down_ = inRate / common;
    const double shrink = std::min(1.0, double(outRate) / inRate);
    half_ = int(std::ceil(80 / shrink));
    const double cutoff = 0.5 * shrink * 0.955;   // cycles per input sample
    table_.resize(size_t(up_) * 2 * half_);
    const double pi = 3.141592653589793, beta = 10;
    for (int p = 0; p < up_; ++p) {
      float* phase = &table_[size_t(p) * 2 * half_];
      double sum = 0;
      for (int i = 0; i < 2 * half_; ++i) {
        const double t = i - (half_ - 1) - double(p) / up_;
        const double s = t == 0 ? 2 * cutoff : std::sin(2 * pi * cutoff * t) / (pi * t);
        const double edge = std::max(0.0, 1 - (t / half_) * (t / half_));
        const double v = s * bessel(beta * std::sqrt(edge)) / bessel(beta);
        phase[i] = float(v);
        sum += v;
      }
      for (int i = 0; i < 2 * half_; ++i) phase[i] = float(phase[i] / sum);
    }
    history_.assign(half_ - 1, 0.f);   // silence before the file starts
    base_ = -(half_ - 1);
  }

  // Appends as many output samples as the input so far allows.
  void process(const float* in, int n, std::vector<float>& out) {
    history_.insert(history_.end(), in, in + n);
    received_ += n;
    produce(out, received_);
  }

  // Call once at the end of the file.
  void finish(std::vector<float>& out) {
    history_.insert(history_.end(), size_t(half_) + 1, 0.f);
    produce(out, received_ + half_ + 1);
  }

 private:
  static double bessel(double x) {
    double term = 1, sum = 1;
    for (int k = 1; k < 40; ++k) { term *= (x / (2 * k)) * (x / (2 * k)); sum += term; }
    return sum;
  }

  // Four sums side by side, which the compiler turns into one vector operation; a single sum it
  // may not reorder. Almost all of an import's time is spent here.
  static float dot(const float* x, const float* h, int n) {
    float sum[4] = {};
    int i = 0;
    for (; i + 4 <= n; i += 4)
      for (int k = 0; k < 4; ++k) sum[k] += x[i + k] * h[i + k];
    for (; i < n; ++i) sum[0] += x[i] * h[i];
    return (sum[0] + sum[2]) + (sum[1] + sum[3]);
  }

  void produce(std::vector<float>& out, long long available) {
    const long long total = (received_ * up_ + down_ - 1) / down_;
    while (made_ < total) {
      const long long at = made_ * down_;
      const long long index = at / up_;
      if (index + half_ >= available) break;
      const float* x = &history_[size_t(index - (half_ - 1) - base_)];
      const float* h = &table_[size_t(at % up_) * 2 * half_];
      out.push_back(dot(x, h, 2 * half_));
      ++made_;
    }
    const long long keep = made_ * down_ / up_ - (half_ - 1);
    if (keep - base_ > 65536) {
      history_.erase(history_.begin(), history_.begin() + (keep - base_));
      base_ = keep;
    }
  }

  int up_ = 1, down_ = 1, half_ = 80;
  std::vector<float> table_, history_;
  long long base_ = 0, received_ = 0, made_ = 0;
};
