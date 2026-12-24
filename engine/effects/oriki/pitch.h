#pragma once
#include <algorithm>
#include <cmath>

// Pitch by YIN (A. de Cheveigné and H. Kawahara, "YIN, a fundamental frequency estimator for
// speech and music", JASA 111, 2002): the lag at which the signal is least unlike itself, taken as
// the first that is good enough, so that a multiple of the period is not taken for it. It is
// searched at a quarter of the rate and then placed exactly at the full rate.
namespace oriki {

constexpr int kDown = 4;
constexpr int kWindow = 1536;                      // compared, at 48 kHz: 32 ms; in fours at both rates
constexpr int kShortest = 52, kLongest = 692;      // periods: 923 Hz to 69 Hz
constexpr int kSpan = kWindow + kLongest + 8;      // of the sound needed for one estimate
constexpr float kGood = 0.15f, kVoiced = 0.35f;    // YIN's measure: below these, a clear and a usable period
constexpr float kQuiet = 0.0018f;                  // -55 dBFS: quieter than this has no pitch

struct Found {
  float period = 0;       // in samples, or 0 where there is none
};

// The sum of the squares of the differences of two stretches. Four sums side by side, which a
// processor can work out at once.
inline float unlike(const float* a, const float* b, int n) {
  float s0 = 0, s1 = 0, s2 = 0, s3 = 0;
  for (int i = 0; i < n; i += 4) {
    const float e0 = a[i] - b[i], e1 = a[i + 1] - b[i + 1], e2 = a[i + 2] - b[i + 2], e3 = a[i + 3] - b[i + 3];
    s0 += e0 * e0;
    s1 += e1 * e1;
    s2 += e2 * e2;
    s3 += e3 * e3;
  }
  return (s0 + s1) + (s2 + s3);
}

// `x` is kSpan samples centred on the moment asked about.
inline Found estimate(const float* x) {
  constexpr int kShort = kWindow / kDown, kLags = kLongest / kDown + 2;
  float low[kSpan / kDown];
  for (int i = 0; i < kSpan / kDown; ++i)
    low[i] = 0.25f * (x[kDown * i] + x[kDown * i + 1] + x[kDown * i + 2] + x[kDown * i + 3]);
  double power = 0;
  for (int i = 0; i < kShort; ++i) power += double(low[i]) * low[i];
  if (power < double(kQuiet) * kQuiet * kShort) return {};

  float measure[kLags];
  measure[0] = 1;
  double sum = 0;
  for (int lag = 1; lag < kLags; ++lag) {
    const float d = unlike(low, low + lag, kShort);
    sum += d;
    measure[lag] = sum > 0 ? float(d * lag / sum) : 1.f;
  }
  const int first = kShortest / kDown, last = kLags - 2;
  int best = -1;
  for (int lag = first; lag <= last; ++lag)
    if (measure[lag] < kGood && measure[lag] <= measure[lag + 1]) { best = lag; break; }
  if (best < 0) {
    best = first;
    for (int lag = first; lag <= last; ++lag)
      if (measure[lag] < measure[best]) best = lag;
  }
  if (measure[best] > kVoiced) return {};

  // At the full rate, about the lag found.
  const int from = std::max(kShortest - 2, best * kDown - 5), to = std::min(kLongest + 2, best * kDown + 5);
  float near[13];
  int at = from;
  for (int lag = from - 1; lag <= to + 1; ++lag) {
    const float d = unlike(x, x + lag, kWindow);
    near[lag - from + 1] = d;
    if (lag >= from && lag <= to && d < near[at - from + 1]) at = lag;
  }
  const float a = near[at - from], b = near[at - from + 1], c = near[at - from + 2];
  const float bend = a - 2 * b + c;
  const float shift = bend > 0 ? std::min(0.5f, std::max(-0.5f, 0.5f * (a - c) / bend)) : 0.f;
  return {float(at) + shift};
}

}  // namespace oriki
