// Last Bus Stop with the safety limiter behind it: never over the ceiling, nothing added at
// rest, the latency it reports, both ears moved alike, and no clicks while a knob is turned.
#include <algorithm>
#include <memory>
#include "../core/limiter.h"
#include "../effects/lastbus/lastbus.h"
#include "check.h"

constexpr int kRate = 48000;
constexpr double kPi2 = 6.283185307179586;
constexpr int kLate = LastBusStop::kLatency + Limiter::kLatency;

struct Stereo {
  std::vector<float> l, r;
};

static Stereo run(Stereo x, const LastBusStop::Settings& s, int block = 128, bool safety = true,
                  float* reduction = nullptr) {
  auto bus = std::make_unique<LastBusStop>();
  auto last = std::make_unique<Limiter>();
  bus->set(s);
  bus->reset();
  last->setCeilingDb(s.ceilingDb);
  for (size_t i = 0; i < x.l.size(); i += block) {
    const int n = int(std::min<size_t>(block, x.l.size() - i));
    bus->process(&x.l[i], &x.r[i], n);
    if (safety) last->process(&x.l[i], &x.r[i], n);
  }
  if (reduction) *reduction = bus->takeReduction();
  return x;
}

// Sixteen points per sample and 128 taps, finer than anything inside the limiter.
static double truePeak(const std::vector<float>& x) {
  static float taps[16][128];
  if (taps[1][0] == 0)
    for (int p = 0; p < 16; ++p)
      for (int i = 0; i < 128; ++i) {
        const double t = i - 63 - p / 16.0;
        const double s = t == 0 ? 1 : std::sin(kPi2 / 2 * t) / (kPi2 / 2 * t);
        taps[p][i] = float(s * (0.5 + 0.5 * std::cos(kPi2 / 2 * t / 64)));
      }
  float peak = 0;
  for (size_t n = 63; n + 65 < x.size(); ++n) {
    float near = 0;
    for (int i = -1; i <= 2; ++i) near = std::max(near, std::fabs(x[n + i]));
    if (near * 4 < peak) continue;             // cannot reach the peak already found
    for (int p = 0; p < 16; ++p) {
      float v = 0;
      for (int i = 0; i < 128; ++i) v += taps[p][i] * x[n - 63 + i];
      peak = std::max(peak, std::fabs(v));
    }
  }
  return 20 * std::log10(peak);
}

static double truePeak(const Stereo& x) { return std::max(truePeak(x.l), truePeak(x.r)); }

// A kick, a snare of noise and a bass line, panned a little apart.
static Stereo music(int n, float level) {
  Stereo x{std::vector<float>(n), std::vector<float>(n)};
  Noise noise;
  double kick = 0, bass = 0;
  for (int i = 0; i < n; ++i) {
    const int beat = i % 24000, off = (i + 12000) % 24000;
    const double k = std::exp(-beat / 2500.0) * std::sin(kick += kPi2 * (50 + 90 * std::exp(-beat / 900.0)) / kRate);
    const double s = std::exp(-off / 1200.0) * noise.next();
    const double b = 0.4 * std::sin(bass += kPi2 * ((i / 48000) % 2 ? 55.0 : 73.4) / kRate);
    x.l[i] = level * float(k + 0.5 * s + b);
    x.r[i] = level * float(k + 0.8 * s + b * 0.9);
  }
  return x;
}

static Stereo noiseSteps(int n) {
  Stereo x{std::vector<float>(n), std::vector<float>(n)};
  Noise a, b;
  b.state = 99;
  for (int i = 0; i < n; ++i) {
    const float g = (i / 7000) % 2 ? 2.f : 0.05f;
    x.l[i] = g * a.next();
    x.r[i] = g * b.next();
  }
  return x;
}

// Full-scale tones that hide their peaks between samples, and the patterns that make a sinc
// interpolator reach highest.
static Stereo worst(int n) {
  Stereo x{std::vector<float>(n), std::vector<float>(n)};
  for (int i = 0; i < n; ++i) {
    const int part = (i / 8000) % 4;
    float v = 0;
    if (part == 0) v = float(std::sin(kPi2 / 2 * (i / 2.0 + 0.25)));          // a quarter of the rate
    else if (part == 1) v = i % 2 ? 1.f : -1.f;                                // half the rate
    else if (part == 2) {                                                      // signs of a sinc
      const int t = i % 200 - 100;
      v = std::sin(kPi2 / 2 * (t - 0.5)) / (t - 0.5) > 0 ? 1.f : -1.f;
    } else v = std::sin(kPi2 * 997 * i / kRate) > 0 ? 1.f : -1.f;              // a square wave
    x.l[i] = v;
    x.r[i] = -v;
  }
  return x;
}

static void ceilings() {
  const Stereo signals[3] = {music(96000, 0.5f), noiseSteps(48000), worst(48000)};
  const char* names[3] = {"music", "noise", "worst case"};
  for (int k = 0; k < 3; ++k) {
    double over = -100, low = 0;
    for (float ceiling : {-1.f, -6.f})
      for (float push : {6.f, 24.f})
        for (int style : {0, 1, 2})
          for (float look : {1.f, 10.f}) {
            LastBusStop::Settings s;
            s.pushDb = push;
            s.ceilingDb = ceiling;
            s.lookMs = look;
            s.style = style;
            s.releaseMs = look > 5 ? 0.f : 10.f;
            s.punch = look > 5 ? 1.f : 0.f;
            const double peak = truePeak(run(signals[k], s)) - ceiling;
            over = std::max(over, peak);
            low = std::min(low, peak);
          }
    std::printf("      %s: highest peak from %.2f to %+.2f dB against the ceiling\n", names[k], low, over);
    expect(over <= 0, "never over the ceiling");
  }
}

static double db(double v) { return 20 * std::log10(std::max(v, 1e-12)); }

static double worstDiff(const std::vector<float>& out, const std::vector<float>& in, int late) {
  double worst = 0;
  for (size_t i = late; i < out.size(); ++i)
    worst = std::max(worst, double(std::fabs(out[i] - in[i - late])));
  return worst;
}

static void rest() {
  const Stereo quiet = music(48000, 0.2f);
  LastBusStop::Settings s;
  const Stereo out = run(quiet, s, 128, false);
  expect(worstDiff(out.l, quiet.l, LastBusStop::kLatency) == 0 && worstDiff(out.r, quiet.r, LastBusStop::kLatency) == 0,
         "at rest the output is the input, bit for bit, kLatency later");
  s.pushDb = 12;
  s.style = LastBusStop::Warm;
  s.on = false;
  const Stereo off = run(quiet, s);
  expect(worstDiff(off.l, quiet.l, kLate) == 0, "off adds nothing either, at the same latency");
}

static void reportedLatency() {
  for (int style : {0, 1}) {
    Stereo click{std::vector<float>(4000), std::vector<float>(4000)};
    click.l[100] = click.r[100] = 0.3f;
    LastBusStop::Settings s;
    s.style = style;
    s.lookMs = 1;
    const Stereo out = run(click, s);
    const int at = int(std::max_element(out.l.begin(), out.l.end()) - out.l.begin());
    near("a click comes out after the reported latency", at - 100, kLate, 0);
  }
}

static void sharing() {
  Stereo x{std::vector<float>(48000), std::vector<float>(48000)};
  for (int i = 0; i < 48000; ++i) {
    x.l[i] = float((i % 9600 < 4800 ? 1.0 : 0.2) * std::sin(kPi2 * 500 * i / kRate));
    x.r[i] = float(0.1 * std::sin(kPi2 * 1700 * i / kRate));
  }
  LastBusStop::Settings s;
  s.pushDb = 9;
  for (int style : {0, 1, 2}) {
    s.style = style;
    s.width = 1;
    Stereo same = x;
    same.r = same.l;
    for (float& v : same.r) v *= 0.25f;
    const Stereo both = run(same, s, 128, false);
    double apart = 0;
    for (int i = 4000; i < 48000; ++i) apart = std::max(apart, double(std::fabs(both.r[i] - 0.25f * both.l[i])));
    if (style == 0) near("at 100% the quiet ear is turned down with the loud one", apart, 0, 1e-6);
    else expect(apart < 0.05, "the rounding keeps the ears close together");
    s.width = 0;
    const Stereo own = run(x, s, 128, false);
    double moved = 0;
    for (int i = 4000; i < 48000; ++i)
      moved = std::max(moved, std::fabs(db(std::fabs(own.r[i])) - db(std::fabs(x.r[i - LastBusStop::kLatency] * dbToGain(9.f))))
                                  * (std::fabs(own.r[i]) > 0.05f));
    near("at 0% the quiet ear is left alone", moved, 0, 0.01);
  }
}

// How much the body is turned down 30 to 60 ms after a hit, with the hit let through or caught.
static double dipAfterHit(float punch) {
  Stereo x{std::vector<float>(48000), std::vector<float>(48000)};
  for (int i = 0; i < 48000; ++i) {
    double v = 0.2 * std::sin(kPi2 * 1000 * i / kRate);
    if (i >= 24000 && i < 24240) v += std::sin(kPi2 * 200 * i / kRate);
    x.l[i] = x.r[i] = float(v);
  }
  LastBusStop::Settings s;
  s.pushDb = 6;
  s.punch = punch;
  s.releaseMs = 500;
  const Stereo out = run(x, s, 128, false);
  double energy = 0;
  for (int i = 25440; i < 26880; ++i) energy += double(out.l[i + LastBusStop::kLatency]) * out.l[i + LastBusStop::kLatency];
  return 10 * std::log10(energy / 1440 / (0.5 * 0.04 * std::pow(10, 0.6)));
}

static void punch() {
  const double none = dipAfterHit(0), full = dipAfterHit(1);
  std::printf("      body after a hit: %.2f dB at punch 0, %.2f dB at punch 100%%\n", none, full);
  expect(full > none + 1.5, "punch lets a hit through without pulling the body down after it");
}

static void styles() {
  const Stereo x = music(96000, 0.5f);
  double energy[3];
  for (int style : {0, 1, 2}) {
    LastBusStop::Settings s;
    s.pushDb = 12;
    s.style = style;
    s.releaseMs = 200;
    const Stereo out = run(x, s);
    double e = 0;
    for (int i = 4000; i < 96000; ++i) e += double(out.l[i]) * out.l[i];
    energy[style] = 10 * std::log10(e / 92000);
  }
  std::printf("      Clear %.2f, Warm %.2f, Loud %.2f dB rms at push 12\n", energy[0], energy[1], energy[2]);
  expect(energy[2] > energy[0] + 0.3, "Loud comes out louder than Clear");
}

static void blocks() {
  const Stereo x = music(24000, 0.7f);
  LastBusStop::Settings s;
  s.pushDb = 8;
  s.style = LastBusStop::Warm;
  s.releaseMs = 0;
  const Stereo a = run(x, s, 128), b = run(x, s, 1), c = run(x, s, 97);
  expect(a.l == b.l && a.r == b.r && a.l == c.l, "the same bytes from any block size");
}

// Turning a knob across its range in 50 ms puts no more into the top of the spectrum than
// turning it slowly does.
static double roughness(void (*turn)(LastBusStop::Settings&, float), int samples) {
  auto bus = std::make_unique<LastBusStop>();
  auto last = std::make_unique<Limiter>();
  LastBusStop::Settings s;
  turn(s, 0);
  bus->set(s);
  bus->reset();
  double worst = 0, a = 0, b = 0, c = 0;
  std::vector<float> l(64), r(64);
  int i = 0;
  for (int block = 0; block * 64 < samples + 24000; ++block) {
    turn(s, std::min(1.f, std::max(0.f, float(i - 12000) / samples)));
    bus->set(s);
    for (int k = 0; k < 64; ++k, ++i) l[k] = r[k] = 0.25f * float(std::sin(kPi2 * 200 * i / kRate));
    bus->process(l.data(), r.data(), 64);
    last->process(l.data(), r.data(), 64);
    for (int k = 0; k < 64; ++k) {
      // Third difference: nothing of a 200 Hz tone, all of a step.
      const double d = l[k] - 3 * a + 3 * b - c;
      c = b;
      b = a;
      a = l[k];
      if (i > 4000) worst = std::max(worst, std::fabs(d));
    }
  }
  return worst;
}

static void clicks() {
  struct Knob {
    const char* name;
    void (*turn)(LastBusStop::Settings&, float);
  };
  const Knob knobs[] = {
      {"push", [](LastBusStop::Settings& s, float t) { s.pushDb = 24 * t; }},
      {"ceiling", [](LastBusStop::Settings& s, float t) { s.pushDb = 14, s.ceilingDb = -1 - 5 * t; }},
      {"look ahead", [](LastBusStop::Settings& s, float t) { s.pushDb = 14, s.lookMs = 1 + 9 * t; }},
      {"release", [](LastBusStop::Settings& s, float t) { s.pushDb = 14, s.releaseMs = 10 + 990 * t; }},
      {"punch", [](LastBusStop::Settings& s, float t) { s.pushDb = 14, s.punch = t; }},
      {"width kept", [](LastBusStop::Settings& s, float t) { s.pushDb = 14, s.width = 1 - t; }},
      {"style", [](LastBusStop::Settings& s, float t) { s.pushDb = 14, s.style = t < 0.5f ? 0 : 1; }},
      {"on", [](LastBusStop::Settings& s, float t) { s.pushDb = 14, s.on = t > 0.5f; }},
  };
  for (const Knob& k : knobs) {
    const double fast = roughness(k.turn, 2400), slow = roughness(k.turn, 48000);
    std::printf("      %-10s fast %.5f slow %.5f\n", k.name, fast, slow);
    expect(fast <= slow * 1.6 + 1e-4, k.name);
  }
}

int main() {
  ceilings();
  rest();
  reportedLatency();
  sharing();
  punch();
  styles();
  blocks();
  clicks();
  return result();
}
