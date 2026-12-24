#include <algorithm>
#include <memory>
#include <vector>
#include "../../engine.h"
#include "../../tests/check.h"
#include "../../tests/filters.h"

static const Filters filters;

struct Ears { std::vector<float> l, r; };

static std::vector<float> sine(float hz, float level, int n) {
  std::vector<float> x(size_t(n), 0.f);
  for (int i = 0; i < n; ++i) x[size_t(i)] = level * std::sin(2 * kPi * hz * float(i) / 48000);
  return x;
}

// Threshold, ratio (place in the list), attack, release, make-up, bass skip, mix, own.
struct Glue {
  float threshold = -20, ratio = 2, attack = 4, release = 0, makeUp = 0, skip = 20, mix = 1, own = 0;
  bool on = true;
};

// Two sounds in one group, hard left and hard right on the dry path, each a sine of its own.
static Ears run(Engine& e, const Glue* glue, const std::vector<float>& first, const std::vector<float>& second,
                float secondGain = 1) {
  e.reset();
  SourceParams p;
  p.mode = Mode::Dry;
  p.azimuth = kPi / 2;
  e.setSource(0, 1, p);
  p.azimuth = -kPi / 2;
  p.gain = secondGain;
  e.setSource(1, 1, p);
  FxSlot slot;
  if (glue) {
    slot.type = int(Fx::Mainland);
    slot.on = glue->on;
    const float set[] = {glue->threshold, glue->ratio, glue->attack, glue->release, glue->makeUp,
                         glue->skip,      glue->mix,   glue->own,    0};
    std::copy(std::begin(set), std::end(set), slot.p);
  }
  for (int i = 0; i < 2; ++i) e.setEffects(i, &slot, glue ? 1 : 0);
  Ears out;
  float l[kBlock], r[kBlock];
  for (size_t at = 0; at + kBlock <= first.size(); at += kBlock) {
    std::copy_n(&first[at], kBlock, e.input(0, 0));
    std::copy_n(&second[at], kBlock, e.input(1, 0));
    e.process(l, r);
    out.l.insert(out.l.end(), l, l + kBlock);
    out.r.insert(out.r.end(), r, r + kBlock);
  }
  return out;
}

static double level(const std::vector<float>& x, int from, int n) {
  double sum = 0;
  for (int i = 0; i < n; ++i) sum += double(x[size_t(from + i)]) * x[size_t(from + i)];
  return 10 * std::log10(sum / n + 1e-30);
}

// How far the glue turns one ear down once settled, in dB.
static double down(const std::vector<float>& with, const std::vector<float>& without, int from = 48000, int n = 9600) {
  return level(without, from, n) - level(with, from, n);
}

int main() {
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  // A peak of -6 dBFS on the left, -18 dBFS on the right.
  const auto loud = sine(997, 0.501187f, 96000), soft = sine(1499, 0.125893f, 96000);
  const Ears plain = run(*e, nullptr, loud, soft);

  // The curve: ratio, and nothing under the threshold. The sum of the two peaks near -4.1 dBFS;
  // with a fast attack and a slow release the detector rides just under the peaks.
  Glue g;
  g.attack = 0;   // 0.1 ms
  g.release = 3;  // 1.2 s
  double reductions[4];
  for (int r = 0; r < 4; ++r) {
    g.ratio = float(r);
    reductions[r] = down(run(*e, &g, loud, soft).l, plain.l);
  }
  const double over = reductions[3] / 0.9;
  near("over the threshold by, as 10:1 has it, dB", over, -4.1 - -20, 1.0);
  near("1.5 : 1, dB", reductions[0], over / 3, 0.05);
  near("2 : 1, dB", reductions[1], over / 2, 0.05);
  near("4 : 1, dB", reductions[2], over * 0.75, 0.05);

  g.ratio = 2;
  const Ears held = run(*e, &g, loud, soft);
  near("moving as one, both sounds are turned down the same, dB", down(held.r, plain.r), down(held.l, plain.l), 0.001);
  Glue under = g;
  under.threshold = 0;
  near("under the threshold nothing moves, dB", down(run(*e, &under, loud, soft).l, plain.l), 0, 0.001);

  // Each its own: the loud one is turned down by what it alone asks, the soft one hardly at all.
  Glue each = g;
  each.own = 1;
  const Ears apart = run(*e, &each, loud, soft);
  near("its own for the loud one, dB", down(apart.l, plain.l), 0.75 * 14, 0.6);
  near("its own for the soft one, dB", down(apart.r, plain.r), 0.75 * 2, 0.6);
  each.own = 0.5f;
  const Ears between = run(*e, &each, loud, soft);
  near("half way between, dB", down(between.r, plain.r), (down(held.r, plain.r) + down(apart.r, plain.r)) / 2, 0.05);

  Glue made = under;
  made.makeUp = 6;
  const auto small = sine(997, 0.05f, 96000), smaller = sine(1499, 0.02f, 96000);
  near("make-up, dB", -down(run(*e, &made, small, smaller).l, run(*e, nullptr, small, smaller).l), 6, 0.001);
  Glue half = g;
  half.mix = 0.5f;
  near("half mixed, dB", down(run(*e, &half, loud, soft).l, plain.l),
       -20 * std::log10(0.5 + 0.5 * std::pow(10, -down(held.l, plain.l) / 20)), 0.02);

  // Bass skip: a 40 Hz sound is heard by the detector through its high-pass.
  const auto low = sine(40, 0.501187f, 96000), nothing = sine(100, 0.f, 96000);
  const Ears bare = run(*e, nullptr, low, nothing);
  Glue bass = g;
  bass.skip = 300;
  near("bass the detector skips is left alone, dB", down(run(*e, &bass, low, nothing).l, bare.l), 0, 0.001);
  expect(down(run(*e, &g, low, nothing).l, bare.l) > 8, "which it is not without the skip");

  // Timing: a step from silence, and back.
  std::vector<float> step(96000, 0.f);
  for (int i = 24000; i < 48000; ++i) step[size_t(i)] = i / 4 % 2 ? 0.5f : -0.5f;   // a level of -6 dBFS
  const std::vector<float> quiet(96000, 0.f);
  std::vector<float> after = step;
  for (int i = 48000; i < 96000; ++i) after[size_t(i)] = i / 4 % 2 ? 0.001f : -0.001f;
  const Ears raw = run(*e, nullptr, after, quiet);
  const int late = Engine::latency() + Engine::kFieldDryDelay;   // no head is set here
  Glue timed = g;
  timed.ratio = 3;
  timed.attack = 5;   // 30 ms
  timed.release = 0;  // 100 ms
  const Ears shaped = run(*e, &timed, after, quiet);
  const double full = down(shaped.l, raw.l, 24000 + late + 14400, 4800);
  near("63% of the way one attack time on, dB", down(shaped.l, raw.l, 24000 + late + 1440 - 8, 16), full * 0.632, 0.3);
  near("37% of the way left one release time after, dB", down(shaped.l, raw.l, 48000 + late + 4800 - 8, 16),
       full * 0.368, 0.3);
  Glue held2 = timed;
  held2.release = 4;  // Auto
  const Ears automatic = run(*e, &held2, after, quiet);
  expect(down(automatic.l, raw.l, 48000 + late + 14400, 480) > down(shaped.l, raw.l, 48000 + late + 14400, 480) + 0.5,
         "Auto holds on longer after a sound that lasted");

  Glue off = g;
  off.on = false;
  near("switched off it does nothing, dB", down(run(*e, &off, loud, soft).l, plain.l), 0, 1e-6);
  return result();
}
