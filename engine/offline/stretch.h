#pragma once
#include <algorithm>
#include <cmath>
#include <complex>
#include <cstddef>
#include <vector>
#include "../core/fft.h"
#include "../effects/oriki/pitch.h"

// Stretch, pitch and throat for the clip editor, on a whole stretch of sound at once, away from
// the audio thread. A single voice is taken apart period by period (pitch-synchronous overlap-add,
// E. Moulines and F. Charpentier, Speech Communication 9, 1990). Anything else goes through a phase
// vocoder with its phases locked to the peaks (J. Laroche and M. Dolson, IEEE Trans. Speech and
// Audio Processing 7, 1999) and started afresh at each hit (after A. Röbel, DAFx 2003).
namespace offline {

struct Shape {
  double stretch = 1;   // the length of the result, as a share of the source's
  double pitch = 0;     // semitones
  double throat = 0;    // semitones the vowels' shape moves, apart from the pitch
  bool reverse = false;
  bool voice = false;   // one voice, to be taken apart by its periods
};

inline int outFrames(int frames, double stretch) { return int(std::llround(frames * stretch)); }

namespace detail {

constexpr double kPi = 3.141592653589793;
using Sound = std::vector<std::vector<float>>;   // one vector a channel

inline std::vector<float> mid(const Sound& in) {
  std::vector<float> m(in[0].size(), 0.f);
  for (const auto& c : in)
    for (size_t i = 0; i < m.size(); ++i) m[i] += c[i] / float(in.size());
  return m;
}

inline float at(const std::vector<float>& x, long i) { return i < 0 || i >= long(x.size()) ? 0.f : x[size_t(i)]; }

// Between samples, by the four about the place (Catmull and Rom).
inline float between(const std::vector<float>& x, double p) {
  const long i = long(std::floor(p));
  const float t = float(p - double(i)), a = at(x, i - 1), b = at(x, i), c = at(x, i + 1), d = at(x, i + 2);
  return b + 0.5f * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
}

// ---- A single voice ----

struct Mark {
  double at;
  double period;
  bool voiced;
};

constexpr int kNoise = 240;   // between marks where there is no pitch: 5 ms

inline std::vector<Mark> marks(const std::vector<float>& x) {
  constexpr int kHop = 256;
  const long n = long(x.size());
  std::vector<float> periods;
  float span[oriki::kSpan];
  for (long c = 0; c < n + kHop; c += kHop) {
    for (int i = 0; i < oriki::kSpan; ++i) span[i] = at(x, c - oriki::kSpan / 2 + i);
    periods.push_back(oriki::estimate(span).period);
  }
  std::vector<Mark> out;
  double p = 0;
  bool was = false;
  while (p < double(n)) {
    const size_t h = std::min(periods.size() - 1, size_t((p + kHop / 2) / kHop));
    const double period = periods[h];
    if (period <= 0) {
      out.push_back({p, kNoise, false});
      p += kNoise;
      was = false;
      continue;
    }
    if (was) {
      // Where, about a period on from the last mark, the sound is most like it was there.
      const double last = out.back().at;
      const int reach = std::max(2, int(period / 8)), half = int(period / 2);
      double best = -1e30, about[3] = {0, 0, 0};
      int shift = 0;
      auto likeness = [&](int d) {
        double s = 0, e = 1e-12;
        for (int i = -half; i <= half; ++i) {
          const float b = between(x, p + d + i);
          s += double(between(x, last + i)) * b;
          e += double(b) * b;
        }
        return s / std::sqrt(e);
      };
      for (int d = -reach; d <= reach; ++d) {
        const double l = likeness(d);
        if (l > best) { best = l; shift = d; }
      }
      about[0] = likeness(shift - 1);
      about[1] = best;
      about[2] = likeness(shift + 1);
      const double bend = about[0] - 2 * about[1] + about[2];
      p += shift + (bend < 0 ? std::max(-0.5, std::min(0.5, 0.5 * (about[0] - about[2]) / bend)) : 0.0);
    }
    out.push_back({p, period, true});
    p += period;
    was = true;
  }
  return out;
}

inline Sound voice(const Sound& in, const Shape& shape, int frames) {
  const std::vector<Mark> found = marks(mid(in));
  const double ratio = std::pow(2.0, shape.pitch / 12), formant = std::pow(2.0, shape.throat / 12);
  Sound out(in.size(), std::vector<float>(size_t(frames), 0.f));
  std::vector<float> weight(size_t(frames), 0.f);
  if (found.empty()) return out;
  size_t m = 0;
  double t = 0;
  bool back = false;
  while (t < frames + kNoise) {
    const double source = t / shape.stretch;
    while (m + 1 < found.size() && std::abs(found[m + 1].at - source) <= std::abs(found[m].at - source)) ++m;
    const Mark& mark = found[m];
    const double half = mark.period;
    // Noise said twice over would ring at the rate it repeats, so every other grain is read backwards.
    back = !mark.voiced && !back;
    const long from = std::max(0L, long(std::ceil(t - half))), to = std::min(long(frames) - 1, long(std::floor(t + half)));
    for (long i = from; i <= to; ++i) {
      const double u = double(i) - t;
      const float w = float(0.5 + 0.5 * std::cos(kPi * u / half));
      const double read = mark.at + (back ? -u : u) * (mark.voiced ? formant : 1.0);
      for (size_t c = 0; c < in.size(); ++c) out[c][size_t(i)] += w * between(in[c], read);
      weight[size_t(i)] += w;
    }
    t += mark.voiced ? mark.period / ratio : double(kNoise);
  }
  for (size_t c = 0; c < in.size(); ++c)
    for (size_t i = 0; i < weight.size(); ++i)
      if (weight[i] > 1e-3f) out[c][i] /= weight[i];
  return out;
}

// ---- Anything else ----

constexpr int kSize = 2048, kHalf = kSize / 2, kBinCount = kHalf + 1, kStep = kSize / 8;
constexpr int kLifter = 80;   // the envelope holds what is broader than the harmonics of a 600 Hz note

using Spectrum = std::vector<std::complex<float>>;

inline Spectrum analyse(const Fft<kSize>& fft, const std::vector<float>& window, const std::vector<float>& x, double centre) {
  float frame[kSize], re[kBinCount], im[kBinCount];
  const long first = std::llround(centre) - kHalf;
  for (int i = 0; i < kSize; ++i) frame[i] = at(x, first + i) * window[size_t(i)];
  fft.forward(frame, re, im);
  Spectrum s(kBinCount);
  for (int k = 0; k < kBinCount; ++k) s[size_t(k)] = {re[k], im[k]};
  return s;
}

// The smooth outline of a spectrum, as natural logarithms, by keeping the low part of its cepstrum.
inline std::vector<float> outline(const Fft<kSize>& fft, const std::vector<float>& magnitude) {
  float frame[kSize], re[kBinCount], im[kBinCount];
  for (int k = 0; k < kBinCount; ++k) frame[k] = std::log(magnitude[size_t(k)] + 1e-6f);
  for (int k = 1; k < kHalf; ++k) frame[kSize - k] = frame[k];
  fft.forward(frame, re, im);   // even, so the cepstrum is real
  for (int q = 0; q < kBinCount; ++q) {
    if (q > kLifter) re[q] = 0;
    im[q] = 0;
  }
  fft.inverse(re, im, frame);
  return {frame, frame + kBinCount};
}

inline Sound vocoder(const Sound& in, double stretch, double warp, int frames) {
  static const Fft<kSize> fft;
  std::vector<float> window(kSize);
  for (int i = 0; i < kSize; ++i) window[size_t(i)] = float(0.5 - 0.5 * std::cos(2 * kPi * i / kSize));
  const std::vector<float> m = mid(in);
  Sound out(in.size(), std::vector<float>(size_t(frames), 0.f));
  std::vector<float> weight(size_t(frames), 0.f);
  // How far each bin's phase has been turned, and the phases heard last.
  std::vector<float> turn(kBinCount, 0.f), heard(kBinCount, 0.f), magnitude(kBinCount), before(kBinCount, 0.f);
  bool first = true;
  int since = 0;
  for (long centre = 0; centre < frames + kHalf; centre += kStep) {
    const double source = double(centre) / stretch;
    const Spectrum now = analyse(fft, window, m, source), past = analyse(fft, window, m, source - kStep);
    float rise = 0, total = 1e-6f;
    for (int k = 0; k < kBinCount; ++k) {
      magnitude[size_t(k)] = std::abs(now[size_t(k)]);
      rise += std::max(0.f, magnitude[size_t(k)] - before[size_t(k)]);
      total += magnitude[size_t(k)];
    }
    // A hit: much of what is here was not there a step ago. The phases are then left as they are.
    const bool hit = !first && rise > 0.35f * total && since > 4;
    since = hit ? 0 : since + 1;
    if (first || hit) {
      std::fill(turn.begin(), turn.end(), 0.f);
    } else {
      std::vector<int> peaks;
      for (int k = 1; k < kHalf; ++k) {
        const float v = magnitude[size_t(k)];
        if (v > magnitude[size_t(k - 1)] && v >= magnitude[size_t(k + 1)] && (k < 2 || v > magnitude[size_t(k - 2)]) &&
            (k > kHalf - 2 || v >= magnitude[size_t(k + 2)]))
          peaks.push_back(k);
      }
      std::vector<float> turned(turn);
      int low = 0;
      for (size_t p = 0; p < peaks.size(); ++p) {
        const int k = peaks[p];
        const float gained = std::arg(now[size_t(k)]) - std::arg(past[size_t(k)]);
        const float rotation = std::remainder(heard[size_t(k)] + gained - std::arg(now[size_t(k)]), float(2 * kPi));
        const int high = p + 1 < peaks.size() ? (k + peaks[p + 1]) / 2 : kHalf;
        for (int j = low; j <= high; ++j) turned[size_t(j)] = rotation;
        low = high + 1;
      }
      turn = turned;
    }
    turn[0] = turn[kHalf] = 0;
    for (int k = 0; k < kBinCount; ++k) heard[size_t(k)] = std::arg(now[size_t(k)]) + turn[size_t(k)];
    before = magnitude;
    first = false;

    std::vector<float> shaping;
    if (warp != 1) {
      const std::vector<float> shape = outline(fft, magnitude);
      shaping.resize(kBinCount);
      for (int k = 0; k < kBinCount; ++k) {
        const double q = std::min(double(kHalf - 1), k / warp);
        const int i = int(q);
        const float moved = shape[size_t(i)] + float(q - i) * (shape[size_t(i + 1)] - shape[size_t(i)]);
        shaping[size_t(k)] = std::exp(std::max(-3.f, std::min(3.f, moved - shape[size_t(k)])));
      }
    }

    // Every channel is turned alike, which keeps them in step with one another.
    for (size_t c = 0; c < in.size(); ++c) {
      const Spectrum own = in.size() == 1 ? now : analyse(fft, window, in[c], source);
      float re[kBinCount], im[kBinCount], frame[kSize];
      for (int k = 0; k < kBinCount; ++k) {
        std::complex<float> v = own[size_t(k)] * std::polar(1.f, turn[size_t(k)]);
        if (!shaping.empty()) v *= shaping[size_t(k)];
        re[k] = v.real();
        im[k] = v.imag();
      }
      fft.inverse(re, im, frame);
      for (int i = 0; i < kSize; ++i) {
        const long o = centre - kHalf + i;
        if (o >= 0 && o < frames) out[c][size_t(o)] += frame[i] * window[size_t(i)];
      }
    }
    for (int i = 0; i < kSize; ++i) {
      const long o = centre - kHalf + i;
      if (o >= 0 && o < frames) weight[size_t(o)] += window[size_t(i)] * window[size_t(i)];
    }
  }
  for (size_t c = 0; c < in.size(); ++c)
    for (size_t i = 0; i < weight.size(); ++i)
      if (weight[i] > 1e-3f) out[c][i] /= weight[i];
  return out;
}

// Reads `in` at `ratio` samples a sample, through a windowed sinc cut below the new half rate.
inline Sound resample(const Sound& in, double ratio, int frames) {
  constexpr int kReach = 24;
  const double cut = std::min(1.0, 1.0 / ratio) * 0.96;
  Sound out(in.size(), std::vector<float>(size_t(frames), 0.f));
  const int reach = int(std::ceil(kReach / cut));
  for (int i = 0; i < frames; ++i) {
    const double p = i * ratio;
    const long centre = long(std::floor(p));
    double sum[2] = {0, 0};
    for (long j = centre - reach + 1; j <= centre + reach; ++j) {
      const double u = (double(j) - p) * cut;
      if (std::abs(u) >= kReach) continue;
      const double s = u == 0 ? 1.0 : std::sin(kPi * u) / (kPi * u);
      const double w = 0.42 + 0.5 * std::cos(kPi * u / kReach) + 0.08 * std::cos(2 * kPi * u / kReach);
      for (size_t c = 0; c < in.size(); ++c) sum[c] += cut * s * w * at(in[c], j);
    }
    for (size_t c = 0; c < in.size(); ++c) out[c][size_t(i)] = float(sum[c]);
  }
  return out;
}

}  // namespace detail

// `in` holds `frames` frames of one or two channels, side by side; `out` gets outFrames() of them.
inline void render(const float* in, int frames, int channels, const Shape& shape, float* out) {
  using namespace detail;
  Sound source(size_t(channels), std::vector<float>(size_t(frames), 0.f));
  for (int i = 0; i < frames; ++i)
    for (int c = 0; c < channels; ++c) source[size_t(c)][size_t(i)] = in[size_t(shape.reverse ? frames - 1 - i : i) * channels + c];
  const int length = outFrames(frames, shape.stretch);
  const bool still = shape.stretch == 1 && shape.pitch == 0 && shape.throat == 0;
  Sound done;
  if (still) {
    done = std::move(source);
  } else if (shape.voice) {
    done = voice(source, shape, length);
  } else {
    // Longer by the pitch's ratio as well, then read back that much faster.
    const double ratio = std::pow(2.0, shape.pitch / 12);
    const double warp = std::pow(2.0, (shape.throat - shape.pitch) / 12);
    Sound longer = vocoder(source, shape.stretch * ratio, warp, int(std::ceil(length * ratio)) + 64);
    done = ratio == 1 ? std::move(longer) : resample(longer, ratio, length);
  }
  for (int i = 0; i < length; ++i)
    for (int c = 0; c < channels; ++c) out[size_t(i) * channels + c] = done[size_t(c)][size_t(i)];
}

}  // namespace offline
