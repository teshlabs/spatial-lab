#include <algorithm>
#include <cmath>
#include <memory>
#include <new>
#include <random>
#include <vector>
#include "../../engine.h"
#include "../../tests/check.h"
#include "../../tests/filters.h"
#include "owambe.h"

static long allocations = 0;
void* operator new(std::size_t n) {
  ++allocations;
  if (void* p = std::malloc(n ? n : 1)) return p;
  throw std::bad_alloc();
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }

static constexpr double kTau = 6.283185307179586;
static const Filters filters;

struct Set { float sub = 0, low = 0, mid = 0, high = 0, air = 0, lift = 0, centre = 120, blur = 0; };

static FxSlot slot(const Set& s, bool on = true) {
  FxSlot f;
  f.type = int(Fx::Owambe);
  f.on = on;
  const float p[owambe::kParams] = {s.sub, s.low, s.mid, s.high, s.air, s.lift, s.centre, s.blur};
  std::copy(p, p + owambe::kParams, f.p);
  return f;
}

static std::unique_ptr<Engine> makeEngine(const HeadData& head) {
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  e->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
  return e;
}

struct Out {
  std::vector<float> l, r;
  float meter[3] = {};
  float sectors[36] = {};
};

// One sound, straight ahead and a metre off with no room, for `seconds`. `change` may set the
// effects again before each block.
template <class F>
static Out render(const HeadData& head, const std::vector<float>& x, F change, int channels = 1,
                  Mode mode = Mode::Near) {
  auto e = makeEngine(head);
  SourceParams p;
  p.mode = mode;
  p.distance = 1;
  p.room = 0;
  e->setSource(0, channels, p);
  change(*e, 0);
  Out out;
  float l[kBlock], r[kBlock], readings[Engine::kReadings];
  const int blocks = int(x.size()) / channels / kBlock;
  for (int b = 0; b < blocks; ++b) {
    if (b) change(*e, b);
    for (int c = 0; c < channels; ++c)
      for (int i = 0; i < kBlock; ++i) e->input(0, c)[i] = x[size_t((b * kBlock + i) * channels + c)];
    e->runInserts(0, kBlock);
    e->process(l, r);
    out.l.insert(out.l.end(), l, l + kBlock);
    out.r.insert(out.r.end(), r, r + kBlock);
    if (b == blocks / 2) e->takeReadings(readings);
  }
  e->readMeter(0, int(Fx::Owambe), out.meter);
  e->takeReadings(readings);
  std::copy(readings + 2, readings + 38, out.sectors);
  return out;
}

static auto with(const Set& s, bool on = true) {
  return [s, on](Engine& e, int b) {
    const FxSlot f = slot(s, on);
    if (!b) e.setEffects(0, &f, 1);
  };
}
static void plain(Engine&, int) {}

static std::vector<float> noise(int n, float level = 0.1f) {
  std::mt19937 rng(7);
  std::normal_distribution<float> normal(0, level);
  std::vector<float> x(static_cast<size_t>(n));
  for (float& v : x) v = normal(rng);
  return x;
}

static std::vector<float> tone(double hz, int n) {
  std::vector<float> x(static_cast<size_t>(n));
  for (int i = 0; i < n; ++i) x[size_t(i)] = 0.2f * float(std::sin(kTau * hz * i / 48000));
  return x;
}

static double energy(const std::vector<float>& a, size_t from) {
  double sum = 0;
  for (size_t i = from; i < a.size(); ++i) sum += double(a[i]) * a[i];
  return sum;
}

static std::vector<float> mono(const Out& o) {
  std::vector<float> m(o.l.size());
  for (size_t i = 0; i < m.size(); ++i) m[i] = o.l[i] + o.r[i];
  return m;
}

int main() {
  // The six parts add back flat.
  {
    double worst = 0;
    for (float centre : {40.f, 120.f, 300.f}) {
      owambe::Splitter s;
      s.tune(centre);
      std::vector<float> h(48000);
      for (int i = 0; i < 48000; ++i) {
        float parts[owambe::kParts];
        s.tick(i == 0 ? 1.f : 0.f, parts);
        for (float v : parts) h[size_t(i)] += v;
      }
      for (double hz = 20; hz < 20000; hz *= 1.07) {
        double re = 0, im = 0;
        for (int i = 0; i < 48000; ++i) {
          re += h[size_t(i)] * std::cos(kTau * hz * i / 48000);
          im -= h[size_t(i)] * std::sin(kTau * hz * i / 48000);
        }
        worst = std::max(worst, std::fabs(10 * std::log10(re * re + im * im)));
      }
    }
    near("the parts add back flat, furthest in dB", worst, 0, 0.01);
  }
  // With the blur full, the two sides of a band are about uncorrelated; with none, the same.
  {
    float edges[owambe::kBands];
    owambe::edges(120, edges);
    double most = 0, least = 1;
    for (int b = 0; b < owambe::kBands; ++b)
      for (float amount : {0.f, 1.f}) {
        owambe::Splitter s;
        s.tune(120);
        owambe::Blur blur;
        blur.tune(edges[b], b < 4 ? edges[b + 1] : 20000.f);
        const std::vector<float> x = noise(240000);
        double ab = 0, aa = 0, bb = 0;
        for (float v : x) {
          float parts[owambe::kParts];
          s.tick(v, parts);
          const float t = blur.tick(0, parts[b + 1]);
          const float l = parts[b + 1] + amount * t, r = parts[b + 1] - amount * t;
          ab += double(l) * r;
          aa += double(l) * l;
          bb += double(r) * r;
        }
        const double c = ab / std::sqrt(aa * bb);
        if (amount == 0) least = std::min(least, c);
        else most = std::max(most, std::fabs(c));
      }
    near("no blur: the sides' correlation", least, 1, 1e-6);
    std::printf("      full blur: the most correlation %.2f\n", most);
    expect(most < 0.05, "full blur makes the sides unlike");
  }

  const HeadData head("D1");
  const std::vector<float> x = noise(96000);
  const size_t from = 24000;
  const Out bare = render(head, x, plain);
  {
    // At rest it is not there at all.
    const Out rest = render(head, x, with(Set{0, 0, 0, 0, 0, 0, 120, 1}));
    double apart = 0;
    for (size_t i = 0; i < bare.l.size(); ++i)
      apart = std::max({apart, double(std::fabs(rest.l[i] - bare.l[i])), double(std::fabs(rest.r[i] - bare.r[i]))});
    near("no width and no lift: furthest from no Owambe", apart, 0, 1e-6);
  }
  {
    // With no width the parts are still split and added back: the ears hear the same level at
    // every frequency. A lift too small to move anything keeps the split running.
    const Set still{0, 0, 0, 0, 0, 0.01f, 120, 1};
    const Out same = render(head, x, with(still));
    const double d = 10 * std::log10((energy(same.l, from) + energy(same.r, from)) / (energy(bare.l, from) + energy(bare.r, from)));
    near("no width: the level against no Owambe, dB", d, 0, 0.1);
    near("no width: the meter's loss, dB", same.meter[0], 0, 0.1);
    double worst = 0;
    for (double hz : {60.0, 150.0, 440.0, 1000.0, 2500.0, 5000.0, 8000.0, 12000.0}) {
      const std::vector<float> t = tone(hz, 48000);
      const Out a = render(head, t, plain), b = render(head, t, with(still));
      worst = std::max(worst, std::fabs(10 * std::log10(energy(b.l, from) / energy(a.l, from))));
    }
    near("no width: furthest tone, dB", worst, 0, 0.2);
  }
  // The lamp says what a fold to mono measures.
  {
    double worst = 0;
    for (const Set& s : {Set{14, 45, 81, 126, 171, 20, 120, 0.5f}, Set{180, 180, 180, 180, 180, 0, 40, 1},
                         Set{0, 90, 90, 90, 90, 0, 300, 0}}) {
      const Out out = render(head, x, with(s));
      const double measured = 10 * std::log10(energy(mono(bare), from) / energy(mono(out), from));
      std::printf("      widths %g %g %g %g %g: lamp %.2f dB, fold-down %.2f dB\n", s.sub, s.low, s.mid, s.high, s.air,
                  out.meter[0], measured);
      worst = std::max(worst, std::fabs(measured - out.meter[0]));
    }
    near("lamp against the measured fold-down, furthest in dB", worst, 0, 0.3);
  }
  // Each band is heard where its knob puts it. The energy map has 36 sectors, the first ahead,
  // counting to the left.
  {
    const auto where = [&](double hz, const Set& s) {
      const Out out = render(head, tone(hz, 48000), with(s));
      return int(std::max_element(out.sectors, out.sectors + 36) - out.sectors);
    };
    const Set s{20, 60, 100, 140, 180, 0, 120, 0};
    const auto aside = [](int sector) { return std::min(sector, 36 - sector) * 10; };
    near("60 Hz, under Centre below: degrees aside", aside(where(60, s)), 0, 0);
    near("190 Hz (Sub, 20 wide): degrees aside", aside(where(180, s)), 10, 0);
    near("380 Hz (Low, 60 wide)", aside(where(380, s)), 30, 0);
    near("1200 Hz (Mid, 100 wide)", aside(where(1200, s)), 50, 0);
    near("4500 Hz (High, 140 wide)", aside(where(4500, s)), 70, 0);
    near("12 kHz (Air, 180 wide)", aside(where(12000, s)), 90, 0);
  }
  // Lift raises the higher bands: a band at the top of the head sounds the same in both ears
  // however wide it is.
  {
    Set s{0, 0, 0, 0, 180, 0, 120, 0};
    const std::vector<float> t = tone(12000, 48000);
    const Out flat = render(head, t, with(s));
    s.lift = 60;
    const Out lifted = render(head, t, with(s));
    double apart = 0;
    for (size_t i = from; i < t.size(); ++i) apart = std::max(apart, double(std::fabs(lifted.l[i] - flat.l[i])));
    expect(apart > 1e-3, "Lift changes where the top band is heard");
  }
  // A stereo sound keeps its sides, and a dry one is left as it is.
  {
    std::vector<float> st(96000);
    const std::vector<float> a = noise(48000), b = tone(700, 48000);
    for (int i = 0; i < 48000; ++i) st[size_t(2 * i)] = a[size_t(i)], st[size_t(2 * i + 1)] = b[size_t(i)];
    const Out wide = render(head, st, with(Set{90, 90, 90, 90, 90, 0, 120, 0}), 2);
    expect(energy(wide.l, from) > 0 && energy(wide.r, from) > 0, "stereo sounds in both ears");
    const Out dry = render(head, x, with(Set{90, 90, 90, 90, 90, 0, 120, 1}), 1, Mode::Dry);
    const Out dryBare = render(head, x, plain, 1, Mode::Dry);
    double apart = 0;
    for (size_t i = 0; i < dry.l.size(); ++i) apart = std::max(apart, double(std::fabs(dry.l[i] - dryBare.l[i])));
    near("dry: furthest from no Owambe", apart, 0, 1e-6);
  }
  // Switched on and off, turned and taken away while it plays: no click, and the voices come back.
  {
    const std::vector<float> t = tone(500, 96000);
    float bend = 0;
    const Out out = render(head, t, [](Engine& e, int b) {
      const Set wide{90, 120, 150, 180, 180, 30, 120, 1}, narrow{0, 10, 0, 20, 0, 0, 300, 0};
      if (b % 40) return;
      const int step = b / 40 % 4;
      const FxSlot f = slot(step == 1 ? narrow : wide, step != 2);
      e.setEffects(0, &f, step == 3 ? 0 : 1);
    });
    for (size_t i = 2000; i + 1 < out.l.size(); ++i) bend = std::max(bend, std::fabs(out.l[i + 1] - 2 * out.l[i] + out.l[i - 1]));
    const Out still = render(head, t, plain);
    float usual = 0;
    for (size_t i = 2000; i + 1 < still.l.size(); ++i) usual = std::max(usual, std::fabs(still.l[i + 1] - 2 * still.l[i] + still.l[i - 1]));
    std::printf("      sharpest bend %.5f, of the tone alone %.5f\n", bend, usual);
    expect(bend < 4 * usual + 0.002f, "no click while it is turned, switched and taken away");
  }
  // Running, being turned and taken away, it takes no memory. More sounds than it has units for,
  // or than there are voices for, still sound.
  {
    auto e = makeEngine(head);
    SourceParams p;
    p.mode = Mode::Room;
    for (int i = 0; i < 12; ++i) e->setSource(i, i % 2 + 1, p);
    const std::vector<float> in = noise(kBlock * 2);
    float l[kBlock], r[kBlock], out[3];
    double total = 0;
    const long before = allocations;
    for (int b = 0; b < 300; ++b) {
      for (int i = 0; i < 12; ++i) {
        const FxSlot f = slot(Set{90, 100, 110, 120, 130, float(b % 60), float(40 + b % 260), 1});
        if (b % 50 == 0) e->setEffects(i, &f, b / 50 % 3 == 2 ? 0 : 1);
        for (int c = 0; c < i % 2 + 1; ++c) std::copy_n(in.data() + c * kBlock, kBlock, e->input(i, c));
      }
      e->process(l, r);
      e->readMeter(1, int(Fx::Owambe), out);
      for (float v : l) total += double(v) * v;
    }
    near("allocations while it runs", double(allocations - before), 0, 0);
    expect(std::isfinite(total) && total > 1, "and it sounds");
  }
  return result();
}
