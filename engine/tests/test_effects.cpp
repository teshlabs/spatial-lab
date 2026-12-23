// Effects inside the whole engine: bypass, alignment, sends, master and no allocation.
#include <algorithm>
#include <memory>
#include <new>
#include "../engine.h"
#include "filters.h"

static long allocations = 0;
void* operator new(std::size_t n) {
  ++allocations;
  if (void* p = std::malloc(n ? n : 1)) return p;
  throw std::bad_alloc();
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }

static const Filters filters;

struct Ears { std::vector<float> l, r; };

static std::unique_ptr<Engine> makeEngine() {
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  return e;
}

static FxSlot fx(Fx type, std::initializer_list<float> p, bool on = true) {
  FxSlot s;
  s.type = int(type);
  s.on = on;
  std::copy(p.begin(), p.end(), s.p);
  return s;
}

static SourceParams dry(float gain = 1) {
  SourceParams p;
  p.mode = Mode::Dry;
  p.gain = gain;
  return p;
}

// Renders one mono sound with the given effects; setUp runs after reset.
template <class F>
static Ears render(Engine& e, const std::vector<float>& x, const SourceParams& p,
                   const std::vector<FxSlot>& effects, int length, F setUp) {
  e.reset();
  e.setSource(0, 1, p);
  e.setEffects(0, effects.data(), int(effects.size()));
  setUp(e);
  Ears out;
  float l[kBlock], r[kBlock];
  for (int at = 0; at < length; at += kBlock) {
    for (int i = 0; i < kBlock; ++i) e.input(0, 0)[i] = at + i < int(x.size()) ? x[at + i] : 0.f;
    e.process(l, r);
    out.l.insert(out.l.end(), l, l + kBlock);
    out.r.insert(out.r.end(), r, r + kBlock);
  }
  return out;
}

static Ears render(Engine& e, const std::vector<float>& x, const SourceParams& p,
                   const std::vector<FxSlot>& effects = {}, int length = 9600) {
  return render(e, x, p, effects, length, [](Engine&) {});
}

static double energy(const std::vector<float>& v, int from = 0, int to = -1) {
  double total = 0;
  for (int i = from; i < (to < 0 ? int(v.size()) : to); ++i) total += double(v[i]) * v[i];
  return total;
}

static double db(double a, double b) { return 10 * std::log10(a / b); }

static std::vector<float> noise(int n, float level) {
  Noise source;
  std::vector<float> x(n);
  for (float& v : x) v = level * source.next();
  return x;
}

static double worstDifference(const std::vector<float>& a, const std::vector<float>& b, int shift = 0) {
  double worst = 0;
  for (int i = shift; i < int(b.size()); ++i) worst = std::max(worst, double(std::fabs(a[i - shift] - b[i])));
  return worst;
}

int main() {
  auto e = makeEngine();
  const auto x = noise(4800, 0.05f);
  const Ears plain = render(*e, x, dry());

  const std::vector<FxSlot> off = {fx(Fx::Eq, {12, 12, 1000, 12, 120, 1, 8000}, false), fx(Fx::Cut, {500, 2000, 24}, false),
                                   fx(Fx::Compressor, {-40, 8, 0.5f, 1, 0, 0, 6}, false)};
  near("switched off, effects change nothing", worstDifference(plain.l, render(*e, x, dry(), off).l), 0, 1e-7);
  near("an effect set flat changes nothing",
       worstDifference(plain.l, render(*e, x, dry(), {fx(Fx::Eq, {0, 0, 1000, 0, 120, 1, 8000, 0, 3000, 2})}).l), 0, 1e-6);

  const Ears cut = render(*e, x, dry(), {fx(Fx::Cut, {20, 2000, 48})});
  expect(db(energy(cut.l), energy(plain.l)) < -8, "a high cut at 2 kHz takes most of white noise away");
  const Ears pressed = render(*e, x, dry(), {fx(Fx::Compressor, {-48, 10, 1, 1, 0, 0, 0})});
  expect(db(energy(pressed.l, 4000), energy(plain.l, 4000)) < -6, "the compressor turns a loud sound down");
  expect(e->latency() == Limiter::kLatency, "no extra delay without a saturator");

  // A saturator delays its sound by 31 samples, and every other sound with it.
  render(*e, x, dry(), {fx(Fx::Saturator, {0, 0, 0})});
  expect(e->latency() == Limiter::kLatency + Oversampled::kLatency, "the delay is reported");
  near("mix at zero is the sound, 31 samples later",
       worstDifference(plain.l, render(*e, x, dry(), {fx(Fx::Saturator, {24, 0, 0})}).l, Oversampled::kLatency), 0, 1e-6);
  {
    e->reset();
    const FxSlot sat = fx(Fx::Saturator, {24, 1, 0});
    e->setSource(0, 1, dry(0));
    e->setEffects(0, &sat, 1);
    e->setSource(1, 1, dry());
    std::vector<float> out;
    float l[kBlock], r[kBlock];
    for (int at = 0; at < 9600; at += kBlock) {
      for (int i = 0; i < kBlock; ++i) e->input(1, 0)[i] = at + i < int(x.size()) ? x[at + i] : 0.f;
      e->process(l, r);
      out.insert(out.end(), l, l + kBlock);
    }
    e->removeSource(1);
    near("a sound beside it is delayed to match", worstDifference(plain.l, out, Oversampled::kLatency), 0, 1e-6);
  }
  // Adding a saturator to another sound while this one plays leaves no hole in it.
  {
    e->reset();
    e->setSource(0, 1, dry(0));
    e->setEffects(0, nullptr, 0);
    e->setSource(1, 1, dry());
    const FxSlot sat = fx(Fx::Saturator, {0, 1, 0});
    float l[kBlock], r[kBlock];
    int silent = 0;
    for (int block = 0; block < 40; ++block) {
      if (block == 20) e->setEffects(0, &sat, 1);
      for (int i = 0; i < kBlock; ++i) e->input(1, 0)[i] = 0.1f;
      e->process(l, r);
      if (block >= 10)
        for (int i = 0; i < kBlock; ++i) silent += std::fabs(l[i]) < 0.05f;
    }
    e->removeSource(1);
    near("samples of silence when a saturator arrives", silent, 0, 0);
  }
  const Ears driven = render(*e, x, dry(), {fx(Fx::Saturator, {24, 1, 0})});
  expect(db(energy(driven.l), energy(plain.l)) > 3, "driven, a quiet sound grows");

  // Sends: heard after the sound has stopped.
  SourceParams left = dry();
  left.azimuth = kPi / 2;
  const auto burst = noise(960, 0.1f);
  const Ears echoed = render(*e, burst, left, {fx(Fx::Delay, {200, 0.5f, -6, 180, 8000})}, 48000);
  const int first = 9600, second = 19200;
  expect(energy(echoed.l, first - 2000, first - 200) + energy(echoed.r, first - 2000, first - 200) < 1e-9,
         "silent before the first echo");
  const double firstEcho = db(energy(echoed.r, first, first + 2000), energy(echoed.l, first, first + 2000));
  const double secondEcho = db(energy(echoed.l, second, second + 2000), energy(echoed.r, second, second + 2000));
  expect(firstEcho > 6, "the first echo of a sound on the left comes from the right");
  expect(secondEcho > 6, "the second comes back to the left");

  const Ears wet = render(*e, burst, dry(), {fx(Fx::Reverb, {-6})}, 96000, [](Engine& g) { g.setReverb(1, 0.3f, 10); });
  const double early = energy(wet.l, 4800, 14400), late = energy(wet.l, 76800, 86400);
  expect(early > 1e-5 && late < early * 1e-4, "the reverb rings on and dies away");
  expect(std::fabs(db(energy(wet.l, 4800, 48000), energy(wet.r, 4800, 48000))) < 3, "and surrounds both ears");

  // Master.
  const Ears pushed = render(*e, x, dry(), {}, 9600, [](Engine& g) { g.setMaster(6, -1.25f, 100); });
  near("push raises the level into the limiter, dB", db(energy(pushed.l), energy(plain.l)), 6, 0.01);
  const Ears held = render(*e, noise(4800, 0.9f), dry(), {}, 9600, [](Engine& g) { g.setMaster(12, -6, 100); });
  float peak = 0;
  for (float v : held.l) peak = std::max(peak, std::fabs(v));
  expect(peak <= dbToGain(-5.5f), "the ceiling holds");
  expect(e->takeTruePeak() > 0.3f && e->takeTruePeak() == 0, "the true peak meter reads and resets");
  e->setMaster(0, -1.25f, 100);

  // Everything at once, on a stereo sound, without taking memory.
  const FxSlot all[] = {fx(Fx::Eq, {3, -3, 700, 2, 120, 1, 8000, -2, 3000, 2}), fx(Fx::Cut, {80, 14000, 24}),
                        fx(Fx::Compressor, {-30, 4, 0.5f, 1, 2, 3, 6}), fx(Fx::Saturator, {12, 0.8f, 0}),
                        fx(Fx::Delay, {120, 0.6f, -10, 70, 4000}), fx(Fx::Reverb, {-12})};
  e->reset();
  SourceParams wide = dry();
  wide.mode = Mode::Room;
  wide.width = 1;
  e->setSource(0, 2, wide);
  float l[kBlock], r[kBlock];
  const long before = allocations;
  e->setEffects(0, all, 6);
  double total = 0;
  for (int b = 0; b < 400; ++b) {
    for (int c = 0; c < 2; ++c)
      for (int i = 0; i < kBlock; ++i) e->input(0, c)[i] = x[(b * kBlock + i + c * 100) % x.size()];
    e->process(l, r);
    for (int i = 0; i < kBlock; ++i) total += double(l[i]) * l[i];
  }
  near("allocations with every effect on", double(allocations - before), 0, 0);
  expect(std::isfinite(total) && total > 1, "and it sounds");

  float odd[kFxParams];
  std::fill(odd, odd + kFxParams, std::nanf(""));
  FxSlot broken = fx(Fx::Eq, {});
  std::copy(odd, odd + kFxParams, broken.p);
  const Ears safe = render(*e, x, dry(), {broken});
  expect(std::isfinite(energy(safe.l)), "numbers that are not numbers are ignored");
  return result();
}
