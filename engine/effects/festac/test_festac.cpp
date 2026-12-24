// Festac against what it says it does: the level at each frequency and speed, the third harmonic
// as the level rises, how much and how fast it wobbles, the hiss, and what it does with nothing.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <memory>
#include <random>
#include <vector>
#include "../../tests/check.h"
#include "festac.h"

static const Oversampled::Filters filters;
static constexpr double kTau = 6.283185307179586;

struct Set {
  float level = 0, bias = 1, bump = 0, wobble = 0, hiss = festac::kNoHiss, output = 0, speed = 1, tape = 1;
};

static std::vector<float> run(const Set& s, std::vector<float> x, bool on = true, int block = 128) {
  auto tape = std::make_unique<festac::Tape>();
  const float p[festac::kParams] = {s.level, s.bias, s.bump, s.wobble, s.hiss, s.output, s.speed, s.tape};
  tape->set(p);
  for (size_t at = 0; at < x.size(); at += size_t(block)) {
    float* one = x.data() + at;
    tape->process(&one, 1, int(std::min(size_t(block), x.size() - at)), filters, on);
  }
  return x;
}

static std::vector<float> tone(double hz, double db, int n = 48000) {
  std::vector<float> x(static_cast<size_t>(n));
  const double a = std::pow(10, db / 20);
  for (int i = 0; i < n; ++i) x[size_t(i)] = float(a * std::sin(kTau * hz * i / 48000));
  return x;
}

// The size of the part of `x` at `hz`, over its second half, through a Hann window.
static double at(const std::vector<float>& x, double hz) {
  double s = 0, c = 0, sum = 0;
  const size_t from = x.size() / 2;
  for (size_t i = from; i < x.size(); ++i) {
    const double w = 0.5 - 0.5 * std::cos(kTau * double(i - from) / double(x.size() - from));
    s += w * x[i] * std::sin(kTau * hz * double(i) / 48000);
    c += w * x[i] * std::cos(kTau * hz * double(i) / 48000);
    sum += w;
  }
  return 2 * std::hypot(s, c) / sum;
}

static double db(double a) { return 20 * std::log10(a + 1e-30); }

static void responseAtEachSpeed() {
  for (int speed = 0; speed < 3; ++speed)
    for (int bias = 0; bias < 3; ++bias) {
      Set s;
      s.speed = float(speed);
      s.bias = float(bias);
      const double middle = db(at(run(s, tone(1000, -30)), 1000)) + 30;
      double worst = 0;
      std::printf("      %4.1f ips, bias %d: 1 kHz %+.2f dB; then", festac::kIps[speed], bias, middle);
      for (double hz : {100.0, 4000.0, 10000.0, 16000.0}) {
        const double got = db(at(run(s, tone(hz, -30)), hz)) + 30 - middle;
        const double want = db(festac::response(hz, speed, 1, bias) / festac::response(1000, speed, 1, bias));
        std::printf(" %g Hz %+.2f (%+.2f)", hz, got, want);
        worst = std::max(worst, std::fabs(got - want));
      }
      std::printf("\n");
      near("level at 1 kHz, dB", middle, 0, 0.5);
      near("furthest from the playback losses, dB", worst, 0, 0.8);
    }
  // The bump, and nothing else moved by it far from it.
  for (int speed = 0; speed < 3; ++speed) {
    Set s;
    s.speed = float(speed);
    const double hz = festac::kBumpHz[speed];
    const std::vector<float> flat = run(s, tone(hz, -30));
    s.bump = 4;
    near("the bump at its frequency, dB", db(at(run(s, tone(hz, -30)), hz) / at(flat, hz)), 4, 0.3);
  }
}

static void harmonics() {
  double last = -200;
  std::printf("      third harmonic of 500 Hz at -24, -18, -12, -6, 0 dBFS in, middle bias:");
  double at18 = 0, at0 = 0;
  bool rises = true;
  for (double level : {-24.0, -18.0, -12.0, -6.0, 0.0}) {
    const std::vector<float> y = run(Set(), tone(500, level));
    const double third = db(at(y, 1500) / at(y, 500));
    std::printf(" %.1f", third);
    rises = rises && third > last;
    last = third;
    if (level == -18) at18 = third;
    if (level == 0) at0 = third;
  }
  std::printf(" dB\n");
  expect(rises, "the third harmonic rises with the level");
  expect(at18 < -50, "little of it at the alignment level");
  expect(at0 > -36 && at0 < -20, "a few per cent at full scale");
  // Under-biased is dirtier than over-biased.
  double by[3];
  for (int bias = 0; bias < 3; ++bias) {
    Set s;
    s.bias = float(bias);
    const std::vector<float> y = run(s, tone(500, -6));
    by[bias] = db(at(y, 1500) / at(y, 500));
  }
  std::printf("      at -6 dBFS, under, middle, over: %.1f %.1f %.1f dB\n", by[0], by[1], by[2]);
  expect(by[0] > by[1] && by[1] > by[2], "under-biased is dirtiest, over-biased cleanest");
}

// The pitch of a 3 kHz tone, from where it crosses zero, as a share of 3 kHz: how far it moves
// and how often it goes above and back.
static void wobble() {
  for (int speed = 0; speed < 3; ++speed) {
    Set s;
    s.speed = float(speed);
    s.wobble = 1;
    const std::vector<float> y = run(s, tone(3000, -18, 48000 * 12));
    std::vector<double> when;
    for (size_t i = 48000 * 2 + 1; i < y.size(); ++i)
      if (y[i - 1] < 0 && y[i] >= 0) when.push_back(double(i - 1) + double(-y[i - 1]) / double(y[i] - y[i - 1]));
    // Over 30 cycles, 10 ms, which keeps the flutter in.
    double most = 0;
    for (size_t i = 30; i < when.size(); ++i)
      most = std::max(most, std::fabs(30 * 48000 / (when[i] - when[i - 30]) / 3000 - 1));
    const double want = 0.005 * festac::kWobbleFor[speed];
    std::printf("      full wobble at %4.1f ips: pitch moves %.3f%% at most\n", festac::kIps[speed], 100 * most);
    near("wobble depth, %", 100 * most, 100 * want, 25 * want);
    // The wow, over long stretches that average the flutter away.
    int crossings = 0;
    bool above = false;
    for (size_t i = 300; i < when.size(); i += 30) {
      const double off = 300 * 48000 / (when[i] - when[i - 300]) / 3000 - 1;
      if (!above && off > want / 4) ++crossings, above = true;
      if (above && off < -want / 4) above = false;
    }
    near("wow, Hz", crossings / 10.0, 0.55, 0.11);
  }
  Set still;
  const std::vector<float> y = run(still, tone(3000, -18));
  expect(at(y, 3000) > 0.99 * std::pow(10, -18.0 / 20) * festac::response(3000, 1, 1, 1) * 0.97,
         "with no wobble the tone stays on its frequency");
}

static void theRest() {
  std::mt19937 rng(5);
  std::uniform_real_distribution<float> u(-1, 1);
  std::vector<float> x(48000);
  for (float& v : x) v = 0.3f * u(rng);
  {
    const std::vector<float> off = run(Set(), x, false);
    double apart = 0;
    for (size_t i = 0; i < x.size(); ++i)
      apart = std::max(apart, double(std::fabs(off[i] - (i < size_t(festac::latency()) ? 0 : x[i - size_t(festac::latency())]))));
    near("off: furthest from the sound itself, late by its latency", apart, 0, 0);
  }
  {
    Set s;
    s.wobble = 0.5f;
    s.hiss = -60;
    s.bump = 3;
    const std::vector<float> a = run(s, x), b = run(s, x, true, 37);
    double apart = 0;
    for (size_t i = 0; i < a.size(); ++i) apart = std::max(apart, double(std::fabs(a[i] - b[i])));
    // The glides are stepped by the block, so only settled settings match to the sample.
    near("the same in blocks of 37 as of 128", apart, 0, 1e-6);
  }
  {
    std::vector<float> then = tone(200, 0, 48000 * 4);
    for (size_t i = 48000; i < then.size(); ++i) then[i] = 0;
    const std::vector<float> y = run(Set(), then);
    double left = 0;
    for (size_t i = 48000 * 2; i < y.size(); ++i) left = std::max(left, double(std::fabs(y[i])));
    near("a second after silence, the most that is left, dBFS", db(left), -200, 70);
  }
  {
    Set s;
    s.hiss = -60;
    std::vector<float> y = run(s, std::vector<float>(48000 * 2));
    double p = 0;
    for (size_t i = 48000; i < y.size(); ++i) p += double(y[i]) * y[i];
    near("hiss at -60, dBFS RMS", 10 * std::log10(p / 48000), -60, 0.5);
  }
  {
    bool bounded = true;
    double most = 0;
    for (int bias = 0; bias < 3; ++bias)
      for (int kind = 0; kind < 3; ++kind)
        for (double hz : {20.0, 997.0, 15000.0}) {
          Set s;
          s.level = 18;
          s.bias = float(bias);
          s.tape = float(kind);
          s.bump = 6;
          std::vector<float> hard = tone(hz, 0);
          for (size_t i = 0; i < hard.size(); ++i) hard[i] = std::max(-1.f, std::min(1.f, 4 * hard[i]));
          for (float v : run(s, hard)) {
            bounded = bounded && std::isfinite(v);
            most = std::max(most, double(std::fabs(v)));
          }
        }
    std::printf("      the loudest it gets: %+.1f dBFS\n", db(most));
    bounded = bounded && most < 30;
    expect(bounded, "stable at full level with everything up");
  }
  {
    // A change of every setting does not click.
    std::vector<float> y = tone(300, -12);
    const std::vector<float> in = y;
    auto tape = std::make_unique<festac::Tape>();
    double usual = 0, worst = 0;
    for (size_t at_ = 0, b = 0; at_ < y.size(); at_ += 128, ++b) {
      if (b % 40 == 0) {
        const int k = int(b / 40);
        const float p[festac::kParams] = {float(k % 3) * 4 - 4, float(k % 3), float(k % 4), 0.2f * float(k % 3),
                                          festac::kNoHiss, -float(k % 2) * 3, float((k / 2) % 3), float((k / 3) % 3)};
        tape->set(p);
      }
      float* one = y.data() + at_;
      tape->process(&one, 1, int(std::min(size_t(128), y.size() - at_)), filters, b % 90 < 70);
    }
    for (size_t i = 1000; i + 1 < y.size(); ++i) worst = std::max(worst, double(std::fabs(y[i + 1] - 2 * y[i] + y[i - 1])));
    usual = std::pow(kTau * 300 / 48000, 2) * 0.6;
    std::printf("      sharpest bend %.5f, of a loud tone alone %.5f\n", worst, usual);
    expect(worst < 4 * usual + 0.002, "no click while the settings change");
  }
}

int main() {
  responseAtEachSpeed();
  harmonics();
  wobble();
  theRest();
  return result();
}
