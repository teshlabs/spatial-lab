#pragma once
#include <algorithm>
#include <cmath>
#include <memory>
#include <vector>
#include "../core/fft.h"

// The headphones' end of playback, after the engine and its meters, as app/src/ears/monitor.ts
// does it in the browser: correction, a place the mix is heard in, then level and mono. Exports
// never pass through it.
namespace monitor {

constexpr int kBlock = 128;
constexpr int kMaxBands = 32;
// The place's room is convolved in blocks this long, which is how late it comes: 21 ms.
constexpr int kPart = 1024;

struct Biquad {
  float b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0;
  float z[2][2] = {};
  void run(int ear, float* x, int n) {
    float s1 = z[ear][0], s2 = z[ear][1];
    for (int i = 0; i < n; ++i) {
      const float in = x[i], out = b0 * in + s1;
      s1 = b1 * in - a1 * out + s2;
      s2 = b2 * in - a2 * out;
      x[i] = out;
    }
    z[ear][0] = std::fabs(s1) > 1e-20f ? s1 : 0;
    z[ear][1] = std::fabs(s2) > 1e-20f ? s2 : 0;
  }
};

// Two ears through four responses: left to left, left to right, right to left, right to right.
class Room {
 public:
  void set(const float* const ir[4], int length) {
    parts_ = (length + kPart - 1) / kPart;
    for (int c = 0; c < 4; ++c) {
      re_[c].assign(size_t(parts_) * kBins, 0);
      im_[c].assign(size_t(parts_) * kBins, 0);
      std::vector<float> block(2 * kPart);
      for (int p = 0; p < parts_; ++p) {
        std::fill(block.begin(), block.end(), 0.f);
        const int from = p * kPart;
        std::copy(ir[c] + from, ir[c] + std::min(length, from + kPart), block.begin());
        fft_.forward(block.data(), &re_[c][size_t(p) * kBins], &im_[c][size_t(p) * kBins]);
      }
    }
    for (int e = 0; e < 2; ++e) {
      pastRe_[e].assign(size_t(parts_) * kBins, 0);
      pastIm_[e].assign(size_t(parts_) * kBins, 0);
      in_[e].assign(2 * kPart, 0);
      out_[e].assign(kPart, 0);
    }
    filled_ = newest_ = 0;
  }

  void run(float* left, float* right, int n) {
    float* ears[2] = {left, right};
    for (int i = 0; i < n; ++i) {
      for (int e = 0; e < 2; ++e) {
        in_[e][size_t(kPart + filled_)] = ears[e][i];
        ears[e][i] = out_[e][size_t(filled_)];
      }
      if (++filled_ == kPart) turn();
    }
  }

 private:
  static constexpr int kBins = kPart + 1;

  void turn() {
    filled_ = 0;
    newest_ = (newest_ + 1) % parts_;
    for (int e = 0; e < 2; ++e) {
      fft_.forward(in_[e].data(), &pastRe_[e][size_t(newest_) * kBins], &pastIm_[e][size_t(newest_) * kBins]);
      std::copy(in_[e].begin() + kPart, in_[e].end(), in_[e].begin());
    }
    float re[kBins], im[kBins], time[2 * kPart];
    for (int to = 0; to < 2; ++to) {
      std::fill(re, re + kBins, 0.f);
      std::fill(im, im + kBins, 0.f);
      for (int from = 0; from < 2; ++from) {
        const int c = 2 * from + to;
        for (int p = 0; p < parts_; ++p) {
          const size_t h = size_t(p) * kBins, x = size_t((newest_ - p + parts_) % parts_) * kBins;
          for (int k = 0; k < kBins; ++k) {
            re[k] += pastRe_[from][x + k] * re_[c][h + k] - pastIm_[from][x + k] * im_[c][h + k];
            im[k] += pastRe_[from][x + k] * im_[c][h + k] + pastIm_[from][x + k] * re_[c][h + k];
          }
        }
      }
      fft_.inverse(re, im, time);
      std::copy(time + kPart, time + 2 * kPart, out_[to].begin());
    }
  }

  Fft<2 * kPart> fft_;
  std::vector<float> re_[4], im_[4], pastRe_[2], pastIm_[2], in_[2], out_[2];
  int parts_ = 0, filled_ = 0, newest_ = 0;
};

// Built whole away from the audio thread, then swapped in.
struct Hearing {
  float preamp = 1;
  int correction = 0, place = 0;
  Biquad bands[kMaxBands], placeBands[kMaxBands];
  bool mono = false;   // the place is one speaker
  std::unique_ptr<Room> room;
  float level = 1;     // what brings the place to the loudness of the mix as it is

  // Holds `level` where what comes out of the place is as loud as what went in, K weighted as in
  // ITU-R BS.1770, the last twenty seconds or so counting most, and never so high as to clip.
  // app/src/ears/monitor.ts does the same in the browser.
  Biquad weigh[2][2];   // dry and wet, two stages each
  double power[2] = {0, 0}, now[2] = {0, 0};
  float peak = 0, held = 0;
  int counted = 0;

  void measure(int which, const float* left, const float* right, int n) {
    float ears[2][kBlock];
    const float* in[2] = {left, right};
    for (int e = 0; e < 2; ++e) {
      std::copy(in[e], in[e] + n, ears[e]);
      weigh[which][0].run(e, ears[e], n);
      weigh[which][1].run(e, ears[e], n);
      for (int i = 0; i < n; ++i) now[which] += double(ears[e][i]) * ears[e][i];
    }
  }

  void follow(const float* left, const float* right, int n) {
    measure(1, left, right, n);
    for (int i = 0; i < n; ++i) peak = std::max({peak, std::fabs(left[i]), std::fabs(right[i])});
    counted += n;
    if (counted < 16384) return;
    // Silence, and the tail after a stop, say nothing about the level.
    if (now[0] / (2 * counted) >= 1e-6) {
      const double keep = std::exp(-counted / 48000.0 / 20);
      for (int k = 0; k < 2; ++k) power[k] = power[k] * keep + now[k];
      if (power[1] > 0) held = std::min(float(std::sqrt(power[0] / power[1])), 0.98f / std::max(peak, 1e-6f));
    }
    now[0] = now[1] = 0;
    counted = 0;
  }

  void start() {
    for (auto& w : weigh) {
      w[0] = {1.53512485958697f, -2.69169618940638f, 1.19839281085285f, -1.69065929318241f, 0.73248077421585f};
      w[1] = {1.f, -2.f, 1.f, -1.99004745483398f, 0.99007225036621f};
    }
    held = level;
  }

  void run(float* left, float* right, int n) {
    for (float* x : {left, right})
      for (int i = 0; i < n; ++i) x[i] *= preamp;
    for (int k = 0; k < correction; ++k) {
      bands[k].run(0, left, n);
      bands[k].run(1, right, n);
    }
    const bool placed = mono || place || room;
    if (placed) measure(0, left, right, n);
    if (mono)
      for (int i = 0; i < n; ++i) left[i] = right[i] = 0.5f * (left[i] + right[i]);
    for (int k = 0; k < place; ++k) {
      placeBands[k].run(0, left, n);
      placeBands[k].run(1, right, n);
    }
    if (room) room->run(left, right, n);
    if (!placed) return;
    follow(left, right, n);
    const float step = 1 - std::exp(-1.f / (0.3f * 48000));
    for (int i = 0; i < n; ++i) {
      level += step * (held - level);
      left[i] *= level;
      right[i] *= level;
    }
  }
};

}  // namespace monitor
