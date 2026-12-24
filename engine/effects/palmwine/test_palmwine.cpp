#include <algorithm>
#include <cmath>
#include <complex>
#include <vector>
#include "../../tests/check.h"
#include "palmwine.h"

static const Oversampled::Filters filters;
static const Saturator::Table table;
static constexpr double kTau = 6.283185307179586;

// Low boost, low cut, low pitch, output, high boost, width, high pitch, high cut, cut at, valve.
struct Set { float lb = 0, lc = 0, lp = 2, out = 0, hb = 0, w = 5, hp = 4, hc = 0, at = 1, valve = 0; };

static void set(palmwine::Palmwine& e, const Set& s) {
  const float p[palmwine::kParams] = {s.lb, s.lc, s.lp, s.out, s.hb, s.w, s.hp, s.hc, s.at, s.valve};
  e.set(p);
}

static std::vector<float> run(palmwine::Palmwine& e, std::vector<float> x, int block = 128, bool on = true) {
  for (size_t from = 0; from < x.size(); from += block) {
    float* at = x.data() + from;
    e.process(&at, 1, int(std::min<size_t>(block, x.size() - from)), filters, table, on);
  }
  return x;
}

static std::vector<float> sine(double hz, float peak, int n = 96000) {
  std::vector<float> x(n);
  for (int i = 0; i < n; ++i) x[i] = peak * float(std::sin(kTau * hz * i / 48000.0));
  return x;
}

static double level(const std::vector<float>& y, int hz) {
  double re = 0, im = 0;
  for (int i = 0; i < 48000; ++i) {
    const double a = kTau * hz * i / 48000.0;
    re += y[y.size() - 48000 + i] * std::cos(a);
    im += y[y.size() - 48000 + i] * std::sin(a);
  }
  return 2 * std::sqrt(re * re + im * im) / 48000;
}

static double db(double x) { return 20 * std::log10(x + 1e-30); }

// The same circuit solved with complex impedances, in dB after the make-up.
static double analogue(const Set& s, double hz) {
  using C = std::complex<double>;
  palmwine::Knobs k{s.lb / 10.0, s.lc / 10.0, s.hb / 10.0, s.w / 10.0, s.hc / 10.0};
  palmwine::Caps c;
  c.boost = palmwine::kBoostCaps[int(s.lp)];
  c.cut = palmwine::kCutCaps[int(s.lp)];
  c.peak = palmwine::kPeakCaps[int(s.hp)];
  c.peakL = 1 / (std::pow(kTau * palmwine::kPeakHz[int(s.hp)], 2) * c.peak);
  c.high = palmwine::kHighCutCaps[int(s.at)];
  const palmwine::Parts p = palmwine::partsFor(k, c);
  const C j(0, kTau * hz);
  const auto par = [](C a, C b) { return a * b / (a + b); };
  const C z1 = par(p.boostBottom, 1.0 / (j * p.peakC) + j * p.peakL + p.width);
  const C sideA = p.cutHighTop + par(p.cutHighBottom, 1.0 / (j * p.cutHighC) + palmwine::kSeriesR);
  const C sideB = par(p.cutLow, 1.0 / (j * p.cutLowC)) + palmwine::kTap + palmwine::kFoot;
  const C both = par(sideA, sideB), ground = par(p.boostLow, 1.0 / (j * p.boostLowC));
  const C i = 1.0 / (p.boostTop + z1 + both + ground);
  return db(std::abs(i * ground + i * both / sideB * palmwine::kFoot) * palmwine::kLoss);
}

static double measured(const Set& s, int hz) {
  palmwine::Palmwine e;
  set(e, s);
  return db(level(run(e, sine(hz, 0.1f)), hz) / 0.1);
}

int main() {
  // The running filter against the circuit, at settings that use every part.
  std::vector<Set> sets;
  for (int lp = 0; lp < 4; ++lp) sets.push_back({10, 0, float(lp)});
  for (int lp = 0; lp < 4; ++lp) sets.push_back({0, 10, float(lp)});
  for (int hp = 0; hp < 7; ++hp) sets.push_back({0, 0, 2, 0, 10, 0, float(hp)});
  sets.push_back({0, 0, 2, 0, 10, 10, 2});
  for (int at = 0; at < 3; ++at) sets.push_back({0, 0, 2, 0, 0, 5, 4, 10, float(at)});
  sets.push_back({5.5, 3.5, 2, 0, 4.5, 6, 4, 2, 1});
  double worst = 0;
  for (const Set& s : sets)
    for (int hz : {20, 30, 60, 100, 200, 400, 1000, 2000, 3000, 4000, 5000, 8000, 10000, 12000, 16000, 18000}) {
      const double off = std::fabs(measured(s, hz) - analogue(s, hz));
      if (off > worst) worst = off;
    }
  near("furthest from the analogue circuit, 20 Hz to 18 kHz, dB", worst, 0, 0.5);

  // Low boost and low cut together: the bump below the pitch and the dip above it.
  const Set trick{10, 10, 2};
  const double bump = measured(trick, 30), dip = measured(trick, 500);
  std::printf("      boost and cut full at 60 Hz: %.1f dB at 30 Hz, %.1f dB at 500 Hz\n", bump, dip);
  expect(bump > 6 && dip < -3, "low boost and cut together make the bump and the dip");

  {
    palmwine::Palmwine e;
    set(e, Set());
    const std::vector<float> in = sine(997, 0.5f, 4800), out = run(e, in);
    float off = 0;
    for (size_t i = 4; i < in.size(); ++i) off = std::max(off, std::fabs(out[i] - in[i - 4]));
    near("at rest: furthest from the input, delayed", off, 0, 0);
  }

  {
    // The valve: slope of one for quiet sounds, mostly second harmonic for loud ones.
    Set s;
    s.valve = 4;
    near("a -40 dBFS tone through the valve at 4, dB", measured(s, 997) , 0, 1.0);
    palmwine::Palmwine e;
    set(e, s);
    const std::vector<float> y = run(e, sine(500, 0.25f));
    const double second = db(level(y, 1000) / level(y, 500)), third = db(level(y, 1500) / level(y, 500));
    double mean = 0;
    for (int i = 48000; i < 96000; ++i) mean += y[i];
    std::printf("      valve 4, a -12 dBFS tone: 2nd %.1f dB, 3rd %.1f dB, standing %.1e\n", second, third, mean / 48000);
    expect(second > -40 && second > third && std::fabs(mean / 48000) < 1e-4, "second harmonic first, and no standing level");
    s.valve = 10;
    palmwine::Palmwine hot;
    set(hot, s);
    const std::vector<float> z = run(hot, sine(5000, 0.7f));
    double wanted = 0, unwanted = 0;
    for (int hz = 500; hz < 20000; hz += 500) (hz % 5000 == 0 ? wanted : unwanted) += std::pow(level(z, hz), 2);
    const double folded = 10 * std::log10(unwanted / wanted);
    std::printf("      folded back below 20 kHz, valve full: %.1f dB\n", folded);
    expect(folded < -60, "little folds back");
  }

  {
    Set s{10, 10, 0, 12, 10, 0, 6, 10, 0, 10};
    palmwine::Palmwine e;
    set(e, s);
    float most = 0;
    for (float v : run(e, sine(60, 4.f))) most = std::max(most, std::fabs(v));
    expect(std::isfinite(most) && most < 30, "everything at full stays in bounds");
    float left = 0;
    const std::vector<float> quiet = run(e, std::vector<float>(96000, 0.f));
    for (size_t i = quiet.size() - 1000; i < quiet.size(); ++i) left = std::max(left, std::fabs(quiet[i]));
    near("silence in, silence out", left, 0, 0);
  }

  {
    const Set s{5.5f, 3.5f, 2, 4, 4.5f, 6, 4, 2, 1, 4};
    palmwine::Palmwine a, b;
    set(a, s);
    set(b, s);
    const std::vector<float> in = sine(220, 0.2f, 9600);
    const std::vector<float> whole = run(a, in, 128), small = run(b, in, 32);
    float apart = 0;
    for (size_t i = 0; i < whole.size(); ++i) apart = std::max(apart, std::fabs(whole[i] - small[i]));
    near("blocks of 128 and of 32 give the same", apart, 0, 1e-6);
    run(a, sine(220, 0.2f, 1280), 128, false);
    const std::vector<float> out = run(a, in, 128, false);
    float off = 0;
    for (size_t i = 4; i < in.size(); ++i) off = std::max(off, std::fabs(out[i] - in[i - 4]));
    near("switched off: furthest from the input, delayed", off, 0, 0);
  }

  {
    // Jumping the switches and knobs makes no click. A click bends the wave sharply: the second
    // difference of a held 200 Hz tone, at its loudest setting, is the measure.
    const auto sharpest = [](const std::vector<float>& v) {
      float bend = 0;
      for (size_t i = 200; i + 1 < v.size(); ++i) bend = std::max(bend, std::fabs(v[i + 1] - 2 * v[i] + v[i - 1]));
      return bend;
    };
    const Set ends[2] = {{2, 0, 0, 0, 2, 2, 0, 0, 0, 0}, {10, 8, 3, 0, 10, 10, 6, 8, 2, 6}};
    float held = 0;
    for (const Set& s : ends) {
      palmwine::Palmwine e;
      set(e, s);
      held = std::max(held, sharpest(run(e, sine(200, 0.1f, 48000))));
    }
    palmwine::Palmwine e;
    set(e, ends[0]);
    std::vector<float> y = sine(200, 0.1f, 48000);
    for (int from = 0, block = 0; from < 48000; from += 128, ++block) {
      set(e, ends[block / 19 % 2]);
      float* at = y.data() + from;
      e.process(&at, 1, std::min(128, 48000 - from), filters, table, true);
    }
    std::printf("      sharpest bend while jumping %.6f, held still %.6f\n", sharpest(y), held);
    expect(sharpest(y) < 3 * held, "no click while everything jumps");
  }

  return result();
}
