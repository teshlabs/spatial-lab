#include <algorithm>
#include <cmath>
#include <memory>
#include <new>
#include <random>
#include <vector>
#include "../../engine.h"
#include "../../tests/check.h"
#include "../../tests/filters.h"
#include "keke.h"

static long allocations = 0;
void* operator new(std::size_t n) {
  ++allocations;
  if (void* p = std::malloc(n ? n : 1)) return p;
  throw std::bad_alloc();
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }

static constexpr double kTau = 6.283185307179586;

struct Set { float mode = 0, speed = 1, depth = 0.5f, apart = 120, orbit = 60, feedback = 0, lean = 0.5f, bass = 20, blend = 1, fast = 0; };

static void set(keke::Keke& k, const Set& s) {
  const float p[keke::kParams] = {s.mode, s.speed, s.depth, s.apart, s.orbit, s.feedback, s.lean, s.bass, s.blend, s.fast, 0};
  k.set(p);
}

struct Out { std::vector<float> rest, v[3]; };

static Out run(const Set& s, const std::vector<float>& x) {
  keke::Keke k;
  set(k, s);
  Out out;
  for (size_t at = 0; at + 128 <= x.size(); at += 128) {
    float voices[3][128], rest[2][128];
    const float* in[1] = {x.data() + at};
    k.process(in, 1, voices, rest);
    out.rest.insert(out.rest.end(), rest[0], rest[0] + 128);
    for (int i = 0; i < 3; ++i) out.v[i].insert(out.v[i].end(), voices[i], voices[i] + 128);
  }
  return out;
}

static std::vector<float> noise(int n) {
  std::mt19937 rng(3);
  std::normal_distribution<float> normal(0, 0.1f);
  std::vector<float> x(static_cast<size_t>(n));
  float pink = 0;
  for (float& v : x) { const float w = normal(rng); pink += 0.05f * (w - pink); v = w * 0.5f + pink * 2; }
  return x;
}

static double power(const std::vector<float>& a, size_t from = 4800) {
  double sum = 0;
  for (size_t i = from; i < a.size(); ++i) sum += double(a[i]) * a[i];
  return sum / double(a.size() - from);
}

// The delay of a voice, in ms, found from clicks every `every` samples.
static std::vector<std::pair<double, double>> delays(const Set& s, int voice, int every, int seconds) {
  std::vector<float> x(size_t(seconds) * 48000, 0.f);
  for (size_t i = 0; i < x.size(); i += size_t(every)) x[i] = 1;
  const Out out = run(s, x);
  std::vector<std::pair<double, double>> found;
  for (size_t i = 0; i + size_t(every) < out.v[voice].size(); i += size_t(every)) {
    size_t best = i + 3;
    for (size_t j = i + 3; j < i + size_t(every); ++j)
      if (std::fabs(out.v[voice][j]) > std::fabs(out.v[voice][best])) best = j;
    double at = double(best - i);
    const float a = out.v[voice][best - 1], b = out.v[voice][best], c = out.v[voice][best + 1];
    at += 0.5 * (a - c) / (a - 2 * b + c);
    found.push_back({double(i) / 48000, at / 48});
  }
  return found;
}

// How often, per second, a series crosses its middle going up.
static double rateOf(const std::vector<std::pair<double, double>>& s) {
  double low = 1e9, high = -1e9;
  for (auto& p : s) low = std::min(low, p.second), high = std::max(high, p.second);
  const double mid = (low + high) / 2;
  std::vector<double> ups;
  bool below = false;
  for (auto& p : s) {
    if (p.second < mid - (high - low) / 4) below = true;
    if (below && p.second > mid) { ups.push_back(p.first); below = false; }
  }
  return ups.size() < 2 ? 0 : double(ups.size() - 1) / (ups.back() - ups.front());
}

static void sweep(const char* name, const std::vector<std::pair<double, double>>& s, double low, double high, double rate) {
  double lo = 1e9, hi = -1e9;
  for (size_t i = 20; i < s.size(); ++i) lo = std::min(lo, s[i].second), hi = std::max(hi, s[i].second);
  std::printf("      %s: %.2f to %.2f ms at %.3f Hz\n", name, lo, hi, rateOf(s));
  near("  its shortest, ms", lo, low, 0.15);
  near("  its longest, ms", hi, high, 0.15);
  near("  its rate, Hz", rateOf(s), rate, rate * 0.03);
}

static const Filters filters;

static FxSlot slot(const Set& s, bool on = true) {
  FxSlot f;
  f.type = int(Fx::Keke);
  f.on = on;
  const float p[keke::kParams] = {s.mode, s.speed, s.depth, s.apart, s.orbit, s.feedback, s.lean, s.bass, s.blend, s.fast, 0};
  std::copy(p, p + keke::kParams, f.p);
  return f;
}

struct Heard { std::vector<float> l, r; float sectors[36] = {}; };

// One mono sound straight ahead at a metre with no room; `change` may set the effects again
// before each block.
template <class F>
static Heard hear(const HeadData& head, const std::vector<float>& x, F change, Mode mode = Mode::Near) {
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  e->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
  SourceParams p;
  p.mode = mode;
  p.distance = 1;
  p.room = 0;
  e->setSource(0, 1, p);
  Heard out;
  float l[kBlock], r[kBlock], readings[Engine::kReadings];
  for (int b = 0; b < int(x.size()) / kBlock; ++b) {
    change(*e, b);
    std::copy_n(x.data() + b * kBlock, kBlock, e->input(0, 0));
    e->runInserts(0, kBlock);
    e->process(l, r);
    out.l.insert(out.l.end(), l, l + kBlock);
    out.r.insert(out.r.end(), r, r + kBlock);
    if (b == 40) e->takeReadings(readings);
  }
  e->takeReadings(readings);
  std::copy(readings + 2, readings + 38, out.sectors);
  return out;
}

static auto with(const Set& s) {
  return [s](Engine& e, int b) {
    const FxSlot f = slot(s);
    if (!b) e.setEffects(0, &f, 1);
  };
}

static std::vector<float> tone(double hz, int n) {
  std::vector<float> x(static_cast<size_t>(n));
  for (int i = 0; i < n; ++i) x[size_t(i)] = 0.2f * float(std::sin(kTau * hz * i / 48000));
  return x;
}

static void engineTests() {
  const HeadData head("D1");
  const std::vector<float> x = noise(48000 * 4);
  const Heard bare = hear(head, x, [](Engine&, int) {});
  {
    Set s;
    s.blend = 0;
    const Heard rest = hear(head, x, with(s));
    double apart = 0;
    for (size_t i = 0; i < bare.l.size(); ++i)
      apart = std::max({apart, double(std::fabs(rest.l[i] - bare.l[i])), double(std::fabs(rest.r[i] - bare.r[i]))});
    near("engine at blend nothing: furthest from no Keke", apart, 0, 1e-6);
  }
  {
    // All blend, the voices 90 degrees apart: sound arrives from ahead and from both sides.
    Set s;
    s.orbit = 90;
    const Heard out = hear(head, x, with(s));
    double all = 0;
    for (float v : out.sectors) all += v;
    for (int sector : {0, 9, 27}) {
      std::printf("      sector %d holds %.2f of the energy\n", sector, out.sectors[sector] / all);
      expect(out.sectors[sector] / all > 0.2, "a voice arrives from there");
    }
  }
  {
    // On average the level at the ears is as it was, in every mode, at any blend and orbit.
    double worst = 0;
    for (int mode = 0; mode < 4; ++mode)
      for (float orbit : {0.f, 60.f, 120.f, 180.f}) {
        std::printf("      mode %d, orbit %3g:", mode, orbit);
        for (float blend : {0.25f, 0.5f, 0.75f, 1.f}) {
          Set s{float(mode), 0.8f, 0.5f};
          s.blend = blend;
          s.orbit = orbit;
          s.bass = 150;
          const Heard out = hear(head, x, with(s));
          const double d = 10 * std::log10((power(out.l) + power(out.r)) / (power(bare.l) + power(bare.r)));
          std::printf(" %+.2f", d);
          worst = std::max(worst, std::fabs(d));
        }
        std::printf(" dB\n");
      }
    near("level change at the ears, furthest, dB", worst, 0, 1.0);
  }
  {
    // A Dry sound has its voices panned to the ears.
    Set s;
    s.orbit = 90;
    const Heard out = hear(head, x, with(s), Mode::Dry), plain = hear(head, x, [](Engine&, int) {}, Mode::Dry);
    double apart = 0;
    for (size_t i = 0; i < out.l.size(); ++i) apart = std::max(apart, double(std::fabs(out.l[i] - plain.l[i])));
    expect(apart > 0.01, "it sounds on a Dry sound too");
  }
  {
    const std::vector<float> t = tone(400, 48000 * 3);
    const Heard still = hear(head, t, [](Engine&, int) {});
    float bend = 0, usual = 0;
    const Heard out = hear(head, t, [](Engine& e, int b) {
      if (b % 60) return;
      const int step = b / 60;
      Set s{float(step % 4), 1, 0.5f};
      s.blend = step % 5 == 3 ? 0.f : 0.7f;
      const FxSlot f = slot(s, step % 7 != 5);
      e.setEffects(0, &f, step % 6 == 4 ? 0 : 1);
    });
    for (size_t i = 2000; i + 1 < out.l.size(); ++i) bend = std::max(bend, std::fabs(out.l[i + 1] - 2 * out.l[i] + out.l[i - 1]));
    for (size_t i = 2000; i + 1 < still.l.size(); ++i) usual = std::max(usual, std::fabs(still.l[i + 1] - 2 * still.l[i] + still.l[i - 1]));
    std::printf("      sharpest bend %.5f, of the tone alone %.5f\n", bend, usual);
    expect(bend < 4 * usual + 0.002f, "no click while the mode, the blend and the switch change");
  }
  {
    // Sixteen sounds ask; eight have it; nothing is taken while it runs.
    auto e = std::make_unique<Engine>();
    e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
    e->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
    for (int i = 0; i < 16; ++i) e->setSource(i, 1, SourceParams());
    float l[kBlock], r[kBlock], out[3];
    double total = 0;
    const long before = allocations;
    for (int b = 0; b < 200; ++b) {
      for (int i = 0; i < 16; ++i) {
        const FxSlot f = slot(Set{float((b / 40 + i) % 4), 3, 0.8f});
        if (b % 40 == 0) e->setEffects(i, &f, b / 40 % 3 == 2 ? 0 : 1);
        std::copy_n(x.data() + (b % 100) * kBlock, kBlock, e->input(i, 0));
      }
      e->process(l, r);
      e->readMeter(0, int(Fx::Keke), out);
      for (float v : l) total += double(v) * v;
    }
    near("allocations while it runs", double(allocations - before), 0, 0);
    expect(std::isfinite(total) && total > 1, "and it sounds");
  }
}

int main() {
  engineTests();
  sweep("chorus", delays({0, 1, 0.5f}, 0, 1920, 8), 9, 15, 1);
  sweep("flanger", delays({2, 0.7f, 1}, 1, 480, 8), 0.25, 5.25, 0.7);
  sweep("rotary's horn", delays({3, 0.8f, 1}, 2, 480, 12), 1.0, 2.0, 0.8);
  {
    Set s{3, 0.8f, 1};
    s.fast = 1;
    const auto d = delays(s, 0, 480, 8);
    near("rotary fast: its rate, Hz", rateOf(d), 6.4, 0.2);
  }
  // The voices are a third of a turn apart.
  {
    const auto a = delays({0, 1, 1}, 0, 960, 4), b = delays({0, 1, 1}, 1, 960, 4);
    double best = 0, score = -1e18;
    for (int lag = 0; lag < 50; ++lag) {
      double sum = 0;
      for (size_t i = 20; i + 60 < a.size(); ++i) sum += (a[i + size_t(lag)].second - 12) * (b[i].second - 12);
      if (sum > score) score = sum, best = lag;
    }
    near("the second voice leads the first by, turns", best * 0.02, 1.0 / 3, 0.02);
  }
  // The phaser's notches pass a steady tone twice a turn.
  {
    std::vector<float> t(48000 * 8);
    for (size_t i = 0; i < t.size(); ++i) t[i] = 0.2f * float(std::sin(kTau * 900 * double(i) / 48000));
    const Out out = run({1, 0.5f, 1}, t);
    double least = 1e9, most = 0;
    for (size_t at = 9600; at + 480 <= out.v[0].size(); at += 480) {
      double sum = 0;
      for (size_t i = at; i < at + 480; ++i) sum += double(out.v[0][i]) * out.v[0][i];
      least = std::min(least, sum);
      most = std::max(most, sum);
    }
    std::printf("      phaser on a 900 Hz tone: %.1f dB between loudest and quietest\n", 10 * std::log10(most / (least + 1e-20)));
    expect(10 * std::log10(most / (least + 1e-20)) > 20, "the phaser's notches sweep");
  }
  {
    Set s;
    s.blend = 0;
    const std::vector<float> x = noise(9600);
    const Out out = run(s, x);
    float off = 0;
    for (size_t i = 0; i < out.rest.size(); ++i) off = std::max({off, std::fabs(out.rest[i] - x[i]), std::fabs(out.v[0][i])});
    near("at blend nothing: furthest from the sound itself", off, 0, 0);
    Set loud{2, 5, 1};
    loud.feedback = 0.95f;
    const Out rung = run(loud, noise(48000 * 4));
    float most = 0;
    for (float v : rung.v[0]) most = std::max(most, std::fabs(v));
    expect(std::isfinite(most) && most < 4, "feedback at full stays in bounds");
  }
  return result();
}
