#include <algorithm>
#include <cmath>
#include <vector>
#include "../../tests/check.h"
#include "suya.h"

static const Oversampled::Filters filters;
static const Saturator::Table table;
static constexpr double kTau = 6.283185307179586;

// High, mid and low heat, split low and high, pepper, curve, blend, output.
struct Knobs { float high = 0, mid = 0, low = 0, lowHz = 200, highHz = 3000, pepper = 0, curve = 0, blend = 1, out = 0; };

static void set(suya::Suya& s, const Knobs& k) {
  const float p[suya::kParams] = {k.high, k.mid, k.low, k.lowHz, k.highHz, k.pepper, k.curve, k.blend, k.out};
  s.set(p);
}

static std::vector<float> run(suya::Suya& s, std::vector<float> x, int factor = 4, int block = 128, bool on = true) {
  for (size_t from = 0; from < x.size(); from += block) {
    float* at = x.data() + from;
    s.process(&at, 1, int(std::min<size_t>(block, x.size() - from)), factor, filters, table, on);
  }
  return x;
}

static std::vector<float> sine(double hz, float peak, int n = 96000) {
  std::vector<float> x(n);
  for (int i = 0; i < n; ++i) x[i] = peak * float(std::sin(kTau * hz * i / 48000.0));
  return x;
}

// The peak level of one frequency over the last second of `y`, which must be a whole number of hertz.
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

static double rmsDb(const std::vector<float>& y) {
  double sum = 0;
  for (size_t i = y.size() - 48000; i < y.size(); ++i) sum += double(y[i]) * y[i];
  return 10 * std::log10(sum / 48000 + 1e-30);
}

int main() {
  // The three bands add back flat, wherever the splits are.
  double worst = 0;
  const float splits[][2] = {{60, 1000}, {200, 3000}, {800, 10000}, {800, 1000}, {60, 10000}};
  for (const auto& at : splits) {
    suya::Split lower, upper;
    lower.set(at[0]);
    upper.set(at[1]);
    suya::Crossover bands;
    std::vector<double> impulse(48000);
    for (int i = 0; i < 48000; ++i) {
      float out[3];
      bands.tick(lower, upper, i == 0 ? 1.f : 0.f, out);
      impulse[i] = double(out[0]) + out[1] + out[2];
    }
    for (double hz : {20.0, 60.0, 100.0, 200.0, 500.0, 800.0, 1000.0, 3000.0, 5000.0, 10000.0, 16000.0, 20000.0}) {
      double re = 0, im = 0;
      for (int i = 0; i < 48000; ++i) {
        re += impulse[i] * std::cos(kTau * hz * i / 48000);
        im += impulse[i] * std::sin(kTau * hz * i / 48000);
      }
      worst = std::max(worst, std::fabs(10 * std::log10(re * re + im * im)));
    }
  }
  near("bands summed, furthest from flat, dB", worst, 0, 0.05);

  {
    // With no heat nothing is done at all but the delay that every setting has.
    suya::Suya s;
    set(s, Knobs());
    const std::vector<float> in = sine(997, 0.5f, 4800), out = run(s, in);
    float off = 0;
    for (size_t i = Oversampled::latency(4); i < in.size(); ++i)
      off = std::max(off, std::fabs(out[i] - in[i - Oversampled::latency(4)]));
    near("no heat: furthest from the input, delayed", off, 0, 0);
  }

  // What each curve makes of a 500 Hz tone, driven 18 dB in the middle band.
  const char* names[] = {"Valve", "Tape", "Diode", "Fold"};
  double third[4], fifth[4];
  for (int curve = 0; curve < 4; ++curve) {
    Knobs k;
    k.mid = 18;
    k.curve = float(curve);
    suya::Suya s;
    set(s, k);
    const std::vector<float> y = run(s, sine(500, 0.2f));
    const double first = level(y, 500), second = db(level(y, 1000) / first);
    third[curve] = db(level(y, 1500) / first);
    fifth[curve] = db(level(y, 2500) / first);
    std::printf("      %-5s: 2nd %.1f, 3rd %.1f, 5th %.1f dB\n", names[curve], second, third[curve], fifth[curve]);
    expect(second < -80 && third[curve] > -30, "odd harmonics only, with no pepper");

    k.pepper = 1;
    suya::Suya peppered;
    set(peppered, k);
    const std::vector<float> z = run(peppered, sine(500, 0.2f));
    double mean = 0;
    for (int i = 48000; i < 96000; ++i) mean += z[i];
    std::printf("      %-5s peppered: 2nd %.1f dB, left at rest %.1e\n", names[curve], db(level(z, 1000) / level(z, 500)), mean / 48000);
    expect(level(z, 1000) / level(z, 500) > 0.05 && std::fabs(mean / 48000) < 1e-4,
           "pepper adds the second harmonic and no standing level");
  }
  expect(third[3] > third[2] || fifth[3] > fifth[2], "Fold turns back on itself, richer than Diode");

  // Loudness stays level as heat rises, for a tone at -18 dBFS.
  double spread = 0;
  for (int curve = 0; curve < 4; ++curve)
    for (float heat : {0.f, 6.f, 12.f, 24.f, 36.f}) {
      Knobs k;
      k.mid = heat;
      k.curve = float(curve);
      suya::Suya s;
      set(s, k);
      spread = std::max(spread, std::fabs(rmsDb(run(s, sine(700, 0.1778f))) - -18.0));
    }
  near("a -18 dBFS tone at every heat and curve, furthest from that, dB", spread, 0, 1.0);

  // What folds back below 20 kHz from a 5 kHz tone, every band driven 24 dB.
  for (int factor : {2, 4}) {
    Knobs k;
    k.high = k.mid = k.low = 24;
    k.lowHz = 800;
    k.highHz = 10000;
    suya::Suya s;
    set(s, k);
    const std::vector<float> y = run(s, sine(5000, 0.5f), factor);
    double wanted = 0, unwanted = 0;
    for (int hz = 500; hz < 20000; hz += 500) (hz % 5000 == 0 ? wanted : unwanted) += std::pow(level(y, hz), 2);
    const double folded = 10 * std::log10(unwanted / wanted);
    std::printf("      folded back below 20 kHz at %dx: %.1f dB\n", factor, folded);
    expect(folded < (factor == 4 ? -70 : -50), "little folds back");
  }

  {
    Knobs k;
    k.high = k.mid = k.low = 36;
    k.pepper = 1;
    k.out = 18;
    k.curve = 3;
    suya::Suya s;
    set(s, k);
    float most = 0;
    for (float v : run(s, sine(60, 4.f))) most = std::max(most, std::fabs(v));
    expect(std::isfinite(most) && most < 16, "everything at full stays in bounds");
    float left = 0;
    const std::vector<float> quiet = run(s, std::vector<float>(96000, 0.f));
    for (size_t i = quiet.size() - 1000; i < quiet.size(); ++i) left = std::max(left, std::fabs(quiet[i]));
    near("silence in, silence out", left, 0, 0);
  }

  {
    // The same from any block size, and switching off leaves the sound only delayed.
    Knobs k;
    k.high = 9;
    k.mid = 16;
    k.low = 12;
    k.pepper = 0.35f;
    k.blend = 0.7f;
    k.out = -3;
    suya::Suya a, b;
    set(a, k);
    set(b, k);
    const std::vector<float> in = sine(220, 0.4f, 9600);
    const std::vector<float> whole = run(a, in, 4, 128), small = run(b, in, 4, 32);
    float apart = 0;
    for (size_t i = 0; i < whole.size(); ++i) apart = std::max(apart, std::fabs(whole[i] - small[i]));
    near("blocks of 128 and of 32 give the same", apart, 0, 1e-6);
    run(a, sine(220, 0.4f, 1280), 4, 128, false);
    const std::vector<float> out = run(a, in, 4, 128, false);
    float off = 0;
    for (size_t i = Oversampled::latency(4); i < in.size(); ++i)
      off = std::max(off, std::fabs(out[i] - in[i - Oversampled::latency(4)]));
    near("switched off: furthest from the input, delayed", off, 0, 0);
  }

  {
    // Sweeping a split or a heat makes no click: no step bigger than the tone's own.
    Knobs k;
    k.mid = 12;
    suya::Suya s;
    set(s, k);
    std::vector<float> y = sine(200, 0.3f, 48000);
    for (int from = 0, block = 0; from < 48000; from += 128, ++block) {
      k.lowHz = block % 38 < 19 ? 60 : 800;
      k.mid = block % 46 < 23 ? 0 : 36;
      k.curve = float(block / 100 % 2);   // and the curve changes from Valve to Tape and back
      set(s, k);
      float* at = y.data() + from;
      s.process(&at, 1, std::min(128, 48000 - from), 4, filters, table, true);
    }
    // A hot tone is nearly square, so its own edges are the measure: held at each end in turn.
    const auto steepest = [](const std::vector<float>& v) {
      float step = 0;
      for (size_t i = 1; i < v.size(); ++i) step = std::max(step, std::fabs(v[i] - v[i - 1]));
      return step;
    };
    float held = 0;
    for (float lowHz : {60.f, 800.f})
      for (float heat : {0.f, 36.f})
        for (float curve : {0.f, 1.f}) {
        Knobs at;
        at.lowHz = lowHz;
        at.mid = heat;
        at.curve = curve;
        suya::Suya still;
        set(still, at);
        held = std::max(held, steepest(run(still, sine(200, 0.3f, 48000))));
      }
    std::printf("      largest step while sweeping %.3f, held still %.3f\n", steepest(y), held);
    expect(steepest(y) < 1.2f * held, "no click while the splits and the heat jump");
  }

  return result();
}
