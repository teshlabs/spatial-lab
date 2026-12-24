#include <algorithm>
#include <cmath>
#include <vector>
#include "../../tests/check.h"
#include "gangan.h"

static const Oversampled::Filters filters;
static constexpr double kTau = 6.283185307179586;

struct Set { float strike = 0, ring = 0, sense = 0.5f, speed = 10, clip = 0, blend = 1; };

static void set(gangan::Gangan& g, const Set& s) {
  const float p[gangan::kParams] = {s.strike, s.ring, s.sense, s.speed, s.clip, s.blend};
  g.set(p);
}

static std::vector<float> run(const Set& s, std::vector<float> x, int block = 128, bool on = true) {
  gangan::Gangan g;
  set(g, s);
  for (size_t from = 0; from < x.size(); from += block) {
    float* at = x.data() + from;
    g.process(&at, 1, int(std::min<size_t>(block, x.size() - from)), 2, filters, on);
  }
  return x;
}

// A hit at `start`: a 500 Hz tone that begins at once and dies with a 60 ms time constant.
static std::vector<float> hit(float peak, int start = 9600, int n = 48000) {
  std::vector<float> x(n, 0.f);
  for (int i = start; i < n; ++i) x[i] = peak * float(std::cos(kTau * 500 * (i - start) / 48000.0) * std::exp(-(i - start) / 2880.0));
  return x;
}

// How much louder `y` is than the delayed `x` over [from, to) samples after the hit, in dB.
static double change(const std::vector<float>& y, const std::vector<float>& x, double fromMs, double toMs) {
  const int late = Oversampled::latency(2), start = 9600;
  double out = 0, in = 0;
  for (int i = start + int(fromMs * 48); i < start + int(toMs * 48); ++i) {
    out += double(y[i + late]) * y[i + late];
    in += double(x[i]) * x[i];
  }
  return 10 * std::log10((out + 1e-30) / (in + 1e-30));
}

int main() {
  const std::vector<float> x = hit(0.5f);
  {
    Set s;
    s.strike = 9;
    const std::vector<float> y = run(s, x);
    const double early = change(y, x, 0, 5), rest = change(y, x, 10, 200);
    std::printf("      strike +9: first 5 ms %+.2f dB, 10 to 200 ms %+.3f dB\n", early, rest);
    expect(early > 4, "Strike lifts the start of the hit");
    near("Strike leaves the rest, dB", rest, 0, 0.5);
    s.strike = -9;
    const double cut = change(run(s, x), x, 0, 5);
    std::printf("      strike -9: first 5 ms %+.2f dB\n", cut);
    expect(cut < -4, "and turns it down when set below nothing");
  }
  {
    Set s;
    s.ring = 9;
    const std::vector<float> y = run(s, x);
    const double early = change(y, x, 0, 10), rest = change(y, x, 60, 200);
    std::printf("      ring +9: first 10 ms %+.3f dB, 60 to 200 ms %+.2f dB\n", early, rest);
    near("Ring leaves the first 10 ms, dB", early, 0, 0.5);
    expect(rest > 4, "and lifts what rings");
    s.ring = -9;
    expect(change(run(s, x), x, 60, 200) < -4, "or turns it down");
  }
  {
    // Twenty dB quieter, the same.
    Set s;
    s.strike = 9;
    s.ring = -6;
    const std::vector<float> low = hit(0.05f);
    double worst = 0;
    const std::vector<float> a = run(s, x), b = run(s, low);
    for (double ms : {0.0, 5.0, 20.0, 60.0, 120.0})
      worst = std::max(worst, std::fabs(change(a, x, ms, ms + 5) - change(b, low, ms, ms + 5)));
    near("20 dB down: furthest from the loud hit's change, dB", worst, 0, 0.1);
  }
  {
    // A steady tone is neither a strike nor a ring.
    Set s;
    s.strike = 15;
    s.ring = 15;
    s.sense = 1;
    std::vector<float> tone(48000);
    for (int i = 0; i < 48000; ++i) tone[i] = 0.3f * float(std::sin(kTau * 60 * i / 48000.0));
    const std::vector<float> y = run(s, tone);
    double out = 0, in = 0;
    for (int i = 24000; i < 47000; ++i) { out += double(y[i + 3]) * y[i + 3]; in += double(tone[i]) * tone[i]; }
    near("a steady 60 Hz tone, change in dB", 10 * std::log10(out / in), 0, 0.1);
  }
  {
    float off = 0;
    const std::vector<float> y = run(Set(), x), z = [&] { Set s; s.strike = 9; return run(s, x, 128, false); }();
    for (size_t i = 3; i < x.size(); ++i) off = std::max({off, std::fabs(y[i] - x[i - 3]), std::fabs(z[i] - x[i - 3])});
    near("at rest and switched off: furthest from the input, delayed", off, 0, 0);
  }
  {
    Set s;
    s.clip = 0.6f;   // a ceiling of -6 dBFS
    float most = 0;
    for (float v : run(s, hit(1.5f))) most = std::max(most, std::fabs(v));
    near("Clip at 60%: the highest peak, dBFS", 20 * std::log10(most), -6, 1.0);
    s.strike = 15;
    s.ring = 15;
    s.clip = 0;
    most = 0;
    for (float v : run(s, hit(1.f))) most = std::max(most, std::fabs(v));
    expect(std::isfinite(most) && most < 40, "everything at full stays in bounds");
  }
  {
    Set s{9, -6, 0.5f, 10, 0.3f, 0.8f};
    const std::vector<float> a = run(s, x, 128), b = run(s, x, 32);
    float apart = 0;
    for (size_t i = 0; i < a.size(); ++i) apart = std::max(apart, std::fabs(a[i] - b[i]));
    near("blocks of 128 and of 32 give the same", apart, 0, 1e-6);
  }
  {
    // Jumping the knobs on a steady tone makes no click.
    std::vector<float> y(48000);
    for (int i = 0; i < 48000; ++i) y[i] = 0.3f * float(std::sin(kTau * 200 * i / 48000.0));
    gangan::Gangan g;
    set(g, Set());
    for (int from = 0, block = 0; from < 48000; from += 128, ++block) {
      Set s;
      if (block / 19 % 2) s = {15, -15, 1, 1, 0.5f, 0.5f};
      set(g, s);
      float* at = y.data() + from;
      g.process(&at, 1, std::min(128, 48000 - from), 2, filters, true);
    }
    float bend = 0;
    for (size_t i = 200; i + 1 < y.size(); ++i) bend = std::max(bend, std::fabs(y[i + 1] - 2 * y[i] + y[i - 1]));
    std::printf("      sharpest bend while jumping %.5f\n", bend);
    expect(bend < 0.01f, "no click while everything jumps");
  }
  return result();
}
