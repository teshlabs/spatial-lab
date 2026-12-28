#pragma once
// Measures a room as the engine renders it to two ears: a click from a sound in the room, then
// per octave band the decay time (Schroeder's backward integral, -5 to -35 dB; ISO 3382), the
// clarity C80, and the coherence of the two ears in the tail, against the coherence the same head
// hears in a diffuse field.
#include <algorithm>
#include <cmath>
#include <complex>
#include <memory>
#include <vector>
#include "../engine.h"
#include "filters.h"

namespace room_measure {

constexpr int kBands = 6;
constexpr double kCentre[kBands] = {125, 250, 500, 1000, 2000, 4000};
constexpr double kPiD = 3.14159265358979323846;

inline void fft(std::vector<std::complex<double>>& x, bool back) {
  const size_t n = x.size();
  for (size_t i = 1, j = 0; i < n; ++i) {
    size_t bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) std::swap(x[i], x[j]);
  }
  for (size_t len = 2; len <= n; len <<= 1) {
    const std::complex<double> step = std::polar(1.0, (back ? 2 : -2) * kPiD / double(len));
    for (size_t i = 0; i < n; i += len) {
      std::complex<double> w = 1;
      for (size_t k = 0; k < len / 2; ++k, w *= step) {
        const std::complex<double> a = x[i + k], b = x[i + k + len / 2] * w;
        x[i + k] = a + b;
        x[i + k + len / 2] = a - b;
      }
    }
  }
}

inline std::vector<std::complex<double>> spectrum(const std::vector<float>& h, size_t from, size_t to, size_t n) {
  std::vector<std::complex<double>> x(n);
  for (size_t i = from; i < to && i < h.size() && i - from < n; ++i) x[i - from] = h[i];
  fft(x, false);
  return x;
}

// The octave of `h` round `centre`, cut out with soft edges and no shift in time.
inline std::vector<float> octave(const std::vector<float>& h, double centre) {
  size_t n = 1;
  while (n < h.size() + 4800) n <<= 1;
  auto x = spectrum(h, 0, h.size(), n);
  for (size_t k = 0; k < n; ++k) {
    const double f = double(std::min(k, n - k)) * 48000 / double(n);
    const double away = f > 0 ? std::fabs(std::log2(f / centre)) : 99;
    // Edges half a band from the centre, 0.1 octave wide.
    const double gain = away <= 0.4 ? 1 : away >= 0.5 ? 0 : 0.5 + 0.5 * std::cos((away - 0.4) / 0.1 * kPiD);
    x[k] *= gain;
  }
  fft(x, true);
  std::vector<float> out(h.size());
  for (size_t i = 0; i < h.size(); ++i) out[i] = float(x[i].real() / double(n));
  return out;
}

struct Response {
  std::vector<float> l, r;
  size_t onset = 0;
};

inline double decaySeconds(const Response& ir, double centre) {
  const auto l = octave(ir.l, centre), r = octave(ir.r, centre);
  std::vector<double> left(l.size() + 1, 0);
  for (size_t i = l.size(); i-- > 0;) left[i] = left[i + 1] + double(l[i]) * l[i] + double(r[i]) * r[i];
  // From past the direct sound, so that the decay is the room's.
  const size_t start = ir.onset + 480;
  size_t a = 0, b = 0;
  for (size_t i = start; i < l.size(); ++i) {
    const double db = 10 * std::log10(left[i] / left[start]);
    if (!a && db < -5) a = i;
    if (!b && db < -35) b = i;
  }
  return b ? 2 * double(b - a) / 48000 : 0;
}

inline double clarity(const Response& ir, double centre) {
  const auto l = octave(ir.l, centre), r = octave(ir.r, centre);
  double early = 0, late = 0;
  const size_t split = ir.onset + 3840;
  for (size_t i = ir.onset > 96 ? ir.onset - 96 : 0; i < l.size(); ++i)
    (i < split ? early : late) += double(l[i]) * l[i] + double(r[i]) * r[i];
  return 10 * std::log10(early / std::max(late, 1e-20));
}

// Re(sum L R*) over the root of the powers, in an octave, of two sets of spectra added up.
struct Coherence {
  double both[kBands] = {}, left[kBands] = {}, right[kBands] = {};
  void add(const std::vector<std::complex<double>>& l, const std::vector<std::complex<double>>& r) {
    const size_t n = l.size();
    for (int b = 0; b < kBands; ++b)
      for (size_t k = size_t(kCentre[b] / std::sqrt(2.0) * double(n) / 48000); k <= size_t(kCentre[b] * std::sqrt(2.0) * double(n) / 48000); ++k) {
        both[b] += (l[k] * std::conj(r[k])).real();
        left[b] += std::norm(l[k]);
        right[b] += std::norm(r[k]);
      }
  }
  double at(int b) const { return both[b] / std::sqrt(left[b] * right[b]); }
};

// What the head hears in a diffuse field: every measured direction at once, unrelated.
inline Coherence diffuse(const HeadData& head) {
  Coherence out;
  for (int d = 0; d < head.count; ++d) {
    std::vector<float> l(256), r(256);
    for (int i = 0; i < 256; ++i) {
      l[size_t(i)] = float(head.taps[size_t(d) * 512 + size_t(i)]) * head.scale;
      r[size_t(i)] = float(head.taps[size_t(d) * 512 + 256 + size_t(i)]) * head.scale;
    }
    out.add(spectrum(l, 0, 256, 4096), spectrum(r, 0, 256, 4096));
  }
  return out;
}

// The coherence of the tail, from `after` seconds past the direct sound, in frames of 85 ms.
inline Coherence tail(const Response& ir, double after) {
  Coherence out;
  const size_t from = ir.onset + size_t(after * 48000);
  for (size_t at = from; at + 4096 <= ir.l.size(); at += 4096) out.add(spectrum(ir.l, at, at + 4096, 4096), spectrum(ir.r, at, at + 4096, 4096));
  return out;
}

// How differently the two ears hear the first 80 ms, 0 alike to 1 unrelated: 1 less the largest
// correlation of one against the other within 1 ms, from 350 Hz to 2.8 kHz (ISO 3382-1, IACC).
inline double width(const Response& ir) {
  double sum = 0;
  for (const double centre : {500.0, 1000.0, 2000.0}) {
    const auto l = octave(ir.l, centre), r = octave(ir.r, centre);
    const size_t from = ir.onset > 48 ? ir.onset - 48 : 0, to = std::min(l.size(), ir.onset + 3840);
    double left = 0, right = 0, most = 0;
    for (size_t i = from; i < to; ++i) left += double(l[i]) * l[i], right += double(r[i]) * r[i];
    for (int lag = -48; lag <= 48; ++lag) {
      double both = 0;
      for (size_t i = from + 48; i + 48 < to; ++i) both += double(l[i]) * r[size_t(long(i) + lag)];
      most = std::max(most, std::fabs(both));
    }
    sum += 1 - most / std::sqrt(left * right);
  }
  return sum / 3;
}

struct Place {
  float azimuth = 20, distance = 2;
};

// The response of the room `space` (nine numbers, as app/src/environments.ts) to a click.
inline Response respond(const HeadData& head, const float* space, const Place& place, double seconds) {
  static const Filters filters;
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  e->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
  e->setEnvironment(space);
  SourceParams p;
  p.azimuth = place.azimuth * kPi / 180;
  p.distance = place.distance;
  p.mode = Mode::Room;
  e->setSource(0, 1, p);
  Response out;
  float l[kBlock], r[kBlock];
  for (int block = 0; block < 100; ++block) {
    for (int i = 0; i < kBlock; ++i) e->input(0, 0)[i] = 0;
    e->process(l, r);
  }
  const int blocks = int(seconds * 48000 / kBlock);
  for (int block = 0; block < blocks; ++block) {
    for (int i = 0; i < kBlock; ++i) e->input(0, 0)[i] = block == 0 && i == 0 ? 0.25f : 0.f;
    e->process(l, r);
    out.l.insert(out.l.end(), l, l + kBlock);
    out.r.insert(out.r.end(), r, r + kBlock);
  }
  float peak = 0;
  for (size_t i = 0; i < out.l.size(); ++i) peak = std::max({peak, std::fabs(out.l[i]), std::fabs(out.r[i])});
  while (out.onset < out.l.size() && std::max(std::fabs(out.l[out.onset]), std::fabs(out.r[out.onset])) < 0.1f * peak) ++out.onset;
  return out;
}

}  // namespace room_measure
