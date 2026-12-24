// Effects inside the whole engine: bypass, alignment, sends, master and no allocation.
#include <algorithm>
#include <memory>
#include <new>
#include "../engine.h"
#include "filters.h"
#include "host.h"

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

static void setMaster(Engine& e, float pushDb, float ceilingDb) {
  Engine::Master m;
  m.limit.pushDb = pushDb;
  m.limit.ceilingDb = ceilingDb;
  e.setMaster(m);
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
  int fed = 0;
  for (int at = 0; at < length; at += kBlock) {
    feed(e, 0, 1, at, fed, [&](int, int i) { return i < int(x.size()) ? x[i] : 0.f; });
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

// Lows, Air and Width, and what the master screen reads.
static void masterScreen(Engine& e) {
  const auto level = [&](float hz, float lowsDb, float airDb) {
    std::vector<float> x(24000);
    for (int i = 0; i < 24000; ++i) x[i] = 0.1f * float(std::sin(2 * 3.141592653589793 * hz * i / 48000));
    const Ears out = render(e, x, dry(), {}, 24000, [&](Engine& g) {
      Engine::Master m;
      m.lowsDb = lowsDb;
      m.airDb = airDb;
      g.setMaster(m);
    });
    return energy(out.l, 12000);
  };
  near("Lows at +6 dB raises 40 Hz", db(level(40, 6, 0), level(40, 0, 0)), 6, 0.3);
  near("and leaves 2 kHz", db(level(2000, 6, 0), level(2000, 0, 0)), 0, 0.1);
  near("Air at -6 dB lowers 16 kHz", db(level(16000, 0, -6), level(16000, 0, 0)), -6, 0.3);
  near("and leaves 1 kHz", db(level(1000, 0, -6), level(1000, 0, 0)), 0, 0.1);

  const auto x = noise(48000, 0.1f);
  SourceParams left = dry();
  left.mode = Mode::Room;
  left.azimuth = kPi / 2;
  const auto placed = [&](float width) {
    return render(e, x, left, {}, 24000, [&](Engine& g) {
      Engine::Master m;
      m.width = width;
      g.setMaster(m);
    });
  };
  const Ears narrow = placed(0);
  expect(narrow.l == narrow.r, "Width at 0 gives both ears the same");
  const Ears full = placed(1), wide = placed(2);
  double side = 0, sideWide = 0;
  for (int i = 12000; i < 24000; ++i) {
    side += std::pow(full.l[i] - full.r[i], 2);
    sideWide += std::pow(wide.l[i] - wide.r[i], 2);
  }
  near("Width at 200% doubles what differs between them", db(sideWide, side), 6.02, 0.2);

  float readings[Engine::kReadings];
  e.takeReadings(readings);
  placed(1);
  e.takeReadings(readings);
  const int loudest = int(std::max_element(readings + 2, readings + Engine::kReadings) - (readings + 2));
  near("the energy map puts a sound on the left there", loudest, Engine::kSectors / 4, 0);
  expect(readings[1] >= 0 && readings[1] < 0.8f, "the ears share less of a sound on one side");
  SourceParams both = dry();
  render(e, x, both, {}, 24000);
  e.takeReadings(readings);
  near("and all of a sound straight to both", readings[1], 1, 1e-3);
  near("nothing is held back below the ceiling", readings[0], 0, 1e-6);
  render(e, x, both, {}, 24000, [](Engine& g) { setMaster(g, 24, -6); });
  e.takeReadings(readings);
  expect(readings[0] < -6, "the reading shows what the limiter holds back");
  setMaster(e, 0, -1);
  render(e, std::vector<float>(48000), both, {}, 48000);
  render(e, std::vector<float>(48000), both, {}, 48000);
  e.takeReadings(readings);
  expect(readings[1] == -1, "silence has no share");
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
  expect(e->lead(0) == 0, "nothing is read ahead without a saturator");

  // A saturator makes its sound late by a few samples, which the host makes up by reading ahead.
  render(*e, x, dry(), {fx(Fx::Saturator, {0, 0, 0})});
  expect(e->lead(0) == Oversampled::latency(2), "the delay is reported for its sound alone");
  near("mix at zero is the sound, bit for bit and on time",
       worstDifference(plain.l, render(*e, x, dry(), {fx(Fx::Saturator, {24, 0, 0})}).l), 0, 0);
  near("so is a saturator switched off",
       worstDifference(plain.l, render(*e, x, dry(), {fx(Fx::Saturator, {24, 1, 0}, false)}).l), 0, 0);
  {
    std::vector<float> tone(9600);
    for (int i = 0; i < 9600; ++i) tone[size_t(i)] = 0.01f * std::sin(2 * kPi * 200 * float(i) / 48000);
    const Ears clean = render(*e, tone, dry());
    const Ears through = render(*e, tone, dry(), {fx(Fx::Saturator, {0, 1, 0})});
    double difference = 0, level = 0;
    for (size_t i = 4000; i < clean.l.size(); ++i) {
      difference += (double(through.l[i]) - clean.l[i]) * (through.l[i] - clean.l[i]);
      level += double(clean.l[i]) * clean.l[i];
    }
    expect(db(difference, level) < -45, "a quiet tone through it is in step with one beside it");
  }
  // Adding a saturator while the sound plays leaves no hole in it.
  {
    e->reset();
    e->setSource(0, 1, dry());
    e->setEffects(0, nullptr, 0);
    const FxSlot sat = fx(Fx::Saturator, {0, 1, 0});
    float l[kBlock], r[kBlock];
    int fed = 0, silent = 0;
    for (int block = 0; block < 40; ++block) {
      if (block == 20) e->setEffects(0, &sat, 1);
      feed(*e, 0, 1, block * kBlock, fed, [](int, int) { return 0.1f; });
      e->process(l, r);
      if (block >= 10)
        for (int i = 0; i < kBlock; ++i) silent += std::fabs(l[i]) < 0.05f;
    }
    near("samples of silence when a saturator arrives", silent, 0, 0);
  }
  const Ears driven = render(*e, x, dry(), {fx(Fx::Saturator, {24, 1, 0})});
  expect(db(energy(driven.l), energy(plain.l)) > 3, "driven, a quiet sound grows");

  // Sends: heard after the sound has stopped.
  SourceParams left = dry();
  left.azimuth = kPi / 2;
  const auto burst = noise(960, 0.1f);
  const Ears echoed = render(*e, burst, left, {fx(Fx::Delay, {200, 0.5f, 0.25f, 180, 8000, 5, 20, 0, 0, 0, 1, 0, 0, 1})}, 48000);
  const int first = 9600, second = 19200;
  expect(energy(echoed.l, first - 2000, first - 200) + energy(echoed.r, first - 2000, first - 200) < 1e-9,
         "silent before the first echo");
  const double firstEcho = db(energy(echoed.r, first, first + 2000), energy(echoed.l, first, first + 2000));
  const double secondEcho = db(energy(echoed.l, second, second + 2000), energy(echoed.r, second, second + 2000));
  expect(firstEcho > 6, "the first echo of a sound on the left comes from the right");
  expect(secondEcho > 6, "the second comes back to the left");

  // Each of Eko's echoes where and as loud as it is set, heard through voices of their own.
  {
    std::vector<float> ping(2400);
    for (size_t i = 0; i < ping.size(); ++i)
      ping[i] = 0.2f * std::sin(2 * kPi * 300 * float(i) / 48000) * std::sin(kPi * float(i) / float(ping.size()));
    const auto eko = [](float turn, float away, float count) {
      return std::vector<FxSlot>{fx(Fx::Delay, {200, 0.5f, 0.5f, turn, 20000, count, 20, 0, 0, 0, away, 0, 0, 1})};
    };
    const auto heard = [](const Ears& ears, int k) {
      const int from = k * 9600;
      return std::pair<double, double>(energy(ears.l, from, from + 4000), energy(ears.r, from, from + 4000));
    };
    const Ears round = render(*e, ping, dry(), eko(90, 1, 4), 48000);
    const auto first = heard(round, 1), second = heard(round, 2), third = heard(round, 3), fourth = heard(round, 4);
    expect(db(first.first, first.second) > 3, "turning 90 degrees each: the first echo is on the left");
    expect(std::fabs(db(second.first, second.second)) < 1.5, "the second behind");
    expect(db(third.second, third.first) > 3, "the third on the right");
    expect(std::fabs(db(fourth.first, fourth.second)) < 1.5, "the fourth ahead again");
    const auto both = [&](const Ears& ears, int k) { return heard(ears, k).first + heard(ears, k).second; };
    const Ears still = render(*e, ping, dry(), eko(0, 1, 3), 48000);
    near("each echo quieter by the feedback, dB", db(both(still, 2), both(still, 1)), -6.02, 0.5);
    near("and the third again", db(both(still, 3), both(still, 2)), -6.02, 0.5);
    const Ears receding = render(*e, ping, dry(), eko(0, 2, 3), 48000);
    near("drifting twice as far each time, another 6 dB, dB", db(both(receding, 2), both(receding, 1)), -12.04, 0.6);
    expect(both(still, 4) < 1e-6 * both(still, 1), "and no echo past the count");
  }

  const Ears wet = render(*e, burst, dry(), {fx(Fx::Reverb, {-6})}, 96000, [](Engine& g) { g.setReverb(1, 0.3f, 10); });
  const double early = energy(wet.l, 4800, 14400), late = energy(wet.l, 76800, 86400);
  expect(early > 1e-5 && late < early * 1e-4, "the reverb rings on and dies away");
  expect(std::fabs(db(energy(wet.l, 4800, 48000), energy(wet.r, 4800, 48000))) < 3, "and surrounds both ears");

  // Master.
  const Ears pushed = render(*e, x, dry(), {}, 9600, [](Engine& g) { setMaster(g, 6, -1); });
  near("push raises the level into the limiter, dB", db(energy(pushed.l), energy(plain.l)), 6, 0.01);
  const Ears held = render(*e, noise(4800, 0.9f), dry(), {}, 9600, [](Engine& g) { setMaster(g, 12, -6); });
  float peak = 0;
  for (float v : held.l) peak = std::max(peak, std::fabs(v));
  expect(peak <= dbToGain(-5.5f), "the ceiling holds");
  expect(e->takeTruePeak() > 0.3f && e->takeTruePeak() == 0, "the true peak meter reads and resets");
  setMaster(*e, 0, -1);

  // Everything at once, on a stereo sound, without taking memory.
  const FxSlot all[] = {fx(Fx::Eq, {3, -3, 700, 2, 120, 1, 8000, -2, 3000, 2}), fx(Fx::Cut, {80, 14000, 24}),
                        fx(Fx::Compressor, {-30, 4, 0.5f, 1, 2, 3, 6}), fx(Fx::Saturator, {12, 0.8f, 0}),
                        fx(Fx::Delay, {120, 0.6f, 0.16f, 70, 4000, 16, 200, 0.5f, 0.3f, 10, 1.3f, 6, 0.5f, 0}), fx(Fx::Reverb, {-12}),
                        fx(Fx::GiveWay, {-12, -9, 2000, 40, -50, 100, 40, 200, 1})};
  e->reset();
  SourceParams wide = dry();
  wide.mode = Mode::Room;
  wide.width = 1;
  e->setSource(0, 2, wide);
  e->setSource(1, 1, dry());
  float l[kBlock], r[kBlock];
  const long before = allocations;
  const FxSlot hot = fx(Fx::Suya, {9, 16, 12, 220, 3200, 0.35f, 3, 0.7f, -3});
  const FxSlot two[] = {hot, fx(Fx::Palmwine, {5.5f, 3.5f, 2, 4, 4.5f, 6, 4, 2, 1, 4})};
  e->setEffects(1, two, 2);
  const FxSlot shaper = fx(Fx::Gangan, {6.8f, -2.8f, 0.5f, 12, 0.3f, 1});
  const FxSlot tape = fx(Fx::Festac, {4, 1, 1.5f, 0.3f, -65, -4, 1, 1});
  const FxSlot slowed = fx(Fx::GoSlow, {0, 1, 0, 2, 0, 1, 3, 4, 0, 1, 0, 0, 1, 3, 4, 2, 12, 0.5f, 0.55f, -24, 40, 1, 2, 3000});
  const FxSlot tuned = fx(Fx::Oriki, {24, 0.4f, 1, 3, 0.3f, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4095});
  const FxSlot both[] = {shaper, tape, slowed, tuned};
  e->setEffects(2, both, 4);
  const FxSlot spread = fx(Fx::Owambe, {14, 45, 81, 126, 171, 20, 120, 0.5f});
  const FxSlot trio = fx(Fx::Keke, {3, 0.8f, 0.5f, 120, 60, 0.25f, 0.5f, 150, 0.5f});
  const FxSlot placed[] = {spread, trio};
  e->setSource(3, 1, wide);
  e->setEffects(3, placed, 2);
  e->setEffects(0, all, 7);
  double total = 0;
  Engine::Master mixed;
  mixed.limit.pushDb = 12;
  mixed.limit.style = LastBusStop::Warm;
  mixed.limit.releaseMs = 0;
  mixed.width = 1.4f;
  mixed.lowsDb = 3;
  mixed.airDb = -3;
  float readings[Engine::kReadings];
  for (int b = 0; b < 400; ++b) {
    if (b == 100) e->setMaster(mixed);
    for (int c = 0; c < 2; ++c)
      for (int i = 0; i < kBlock; ++i) e->input(0, c)[i] = x[(b * kBlock + i + c * 100) % x.size()];
    for (int i = 0; i < kBlock; ++i) e->key(1, 0)[i] = x[(b * kBlock + i) % x.size()];
    e->process(l, r);
    e->takeReadings(readings);
    for (int i = 0; i < kBlock; ++i) total += double(l[i]) * l[i];
  }
  setMaster(*e, 0, -1);
  near("allocations with every effect on", double(allocations - before), 0, 0);
  expect(std::isfinite(total) && total > 1, "and it sounds");

  float odd[kFxParams];
  std::fill(odd, odd + kFxParams, std::nanf(""));
  FxSlot broken = fx(Fx::Eq, {});
  std::copy(odd, odd + kFxParams, broken.p);
  const Ears safe = render(*e, x, dry(), {broken});
  expect(std::isfinite(energy(safe.l)), "numbers that are not numbers are ignored");
  masterScreen(*e);
  return result();
}
