// The whole engine: exact output, directions, alignment, glide, distance and no allocation.
#include <algorithm>
#include <cstring>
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
static const HeadData head("D1");
static constexpr int kLate = Engine::latency();
// Set for the runs with the head filters; the field renderer is what is left without a head.
static bool withHead = false;

static std::unique_ptr<Engine> makeEngine() {
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(),
                filters.ambientL.data(), filters.ambientR.data());
  if (withHead)
    e->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
  return e;
}

static int dryDelay() { return withHead ? Engine::kDryDelay : Engine::kFieldDryDelay; }

struct Ears { std::vector<float> l, r; };

static Ears render(Engine& e, const std::vector<float>& x, const SourceParams& p, int length) {
  Ears out;
  e.reset();
  e.setSource(0, 1, p);
  float l[kBlock], r[kBlock];
  for (int at = 0; at < length; at += kBlock) {
    for (int i = 0; i < kBlock; ++i) e.input(0, 0)[i] = at + i < int(x.size()) ? x[at + i] : 0.f;
    e.process(l, r);
    out.l.insert(out.l.end(), l, l + kBlock);
    out.r.insert(out.r.end(), r, r + kBlock);
  }
  return out;
}

static std::vector<float> noise(int n, float level) {
  Noise source;
  std::vector<float> x(n);
  for (float& v : x) v = level * source.next();
  return x;
}

// Kellet's filter: noise with equal energy per octave, like most music.
static std::vector<float> pink(int n, float level) {
  Noise source;
  std::vector<float> x(n);
  float b0 = 0, b1 = 0, b2 = 0;
  for (float& v : x) {
    const float white = source.next();
    b0 = 0.99765f * b0 + white * 0.0990460f;
    b1 = 0.96300f * b1 + white * 0.2965164f;
    b2 = 0.57000f * b2 + white * 1.0526913f;
    v = level * (b0 + b1 + b2 + white * 0.1848f);
  }
  return x;
}

// The ear's weighting from ITU-R BS.1770, at 48 kHz.
static std::vector<float> kWeighted(std::vector<float> x) {
  auto biquad = [&](double b0, double b1, double b2, double a1, double a2) {
    double x1 = 0, x2 = 0, y1 = 0, y2 = 0;
    for (float& v : x) {
      const double y = b0 * v + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
      x2 = x1; x1 = v; y2 = y1; y1 = y;
      v = float(y);
    }
  };
  biquad(1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241, 0.73248077421585);
  biquad(1, -2, 1, -1.99004745483398, 0.99007225036621);
  return x;
}

static std::vector<float> click() { return std::vector<float>{0.5f}; }

static double energy(const std::vector<float>& x) {
  double e = 0;
  for (float v : x) e += double(v) * v;
  return e;
}

// Energy in a band, weighted like pink noise. A slow transform is fine for a test.
static double band(const std::vector<float>& x, double lo, double hi) {
  const int n = 4096;
  double total = 0;
  for (int k = int(lo * n / 48000); k < int(hi * n / 48000); ++k) {
    double re = 0, im = 0;
    for (int i = 0; i < n && i < int(x.size()); ++i) {
      re += x[i] * std::cos(2 * 3.141592653589793 * k * i / n);
      im += x[i] * std::sin(2 * 3.141592653589793 * k * i / n);
    }
    total += (re * re + im * im) / k;
  }
  return total;
}

// Near is given no room here, so that it is the direct sound alone.
static SourceParams at(float azimuthDeg, float elevationDeg, Mode mode = Mode::Near, float distance = 1,
                       float widthDeg = 0) {
  SourceParams p;
  p.azimuth = azimuthDeg * kPi / 180;
  p.elevation = elevationDeg * kPi / 180;
  p.mode = mode;
  p.distance = distance;
  p.width = widthDeg * kPi / 180;
  if (mode == Mode::Near) p.room = 0;
  return p;
}

// Plain convolution of the encoded sound, the slow and obvious way.
static std::vector<double> reference(const std::vector<float>& x, const float gains[16],
                                     const std::vector<float>& taps, int length, int n) {
  std::vector<double> out(n, 0.0), h(length, 0.0);
  for (int c = 0; c < 16; ++c)
    for (int k = 0; k < length; ++k) h[k] += double(gains[c]) * taps[size_t(c) * length + k];
  for (int i = 0; i < n; ++i)
    for (int k = 0; k < length && k <= i; ++k)
      if (i - k < int(x.size())) out[i] += h[k] * x[i - k];
  return out;
}

static double errorDb(const std::vector<float>& got, const std::vector<double>& want) {
  double error = 0, signal = 0;
  for (size_t i = 0; i < want.size() && i + kLate < got.size(); ++i) {
    error += (got[i + kLate] - want[i]) * (got[i + kLate] - want[i]);
    signal += want[i] * want[i];
  }
  return 10 * std::log10(error / signal);
}

static void matchesReference(Engine& e) {
  const int n = 100 * kBlock;
  const auto x = noise(n, 0.02f);
  for (const Mode mode : {Mode::Near, Mode::Room}) {
    const SourceParams p = at(35, 20, mode);
    const Ears got = render(e, x, p, n + 512);
    float g[16];
    encode3(p.azimuth, p.elevation, g);
    for (int ear = 0; ear < 2; ++ear) {
      std::vector<double> want =
          mode == Mode::Near
              ? reference(x, g, ear == 0 ? filters.directL : filters.directR, 256, n)
              : reference(x, g, ear == 0 ? filters.ambientL : filters.ambientR, 8192, n);
      if (mode == Mode::Room) {
        // At 1 m the reflections arrive 978 and 1271 samples later from 100 degrees each side.
        const int delay[2] = {978, 1271};
        const float side[2] = {100, -100};
        for (int r = 0; r < 2; ++r) {
          float wall[16];
          encode3(side[r] * kPi / 180, 0, wall);
          for (float& v : wall) v *= 0.125f;
          const auto extra = reference(x, wall, ear == 0 ? filters.directL : filters.directR, 256, n);
          for (int i = delay[r]; i < n; ++i) want[i] += extra[i - delay[r]];
        }
      }
      for (double& v : want) v *= Engine::kBinauralGain;
      const double db = errorDb(ear == 0 ? got.l : got.r, want);
      std::printf("      %s ear %d: error %.1f dB under the signal\n",
                  mode == Mode::Near ? "near" : "room", ear, -db);
      expect(db < -90, "engine output matches plain convolution");
    }
  }
}

static void directions(Engine& e) {
  const auto x = noise(8192, 0.05f);
  const Ears left = render(e, x, at(90, 0), 9600), right = render(e, x, at(-90, 0), 9600);
  const double ild = 10 * std::log10(energy(left.l) / energy(left.r));
  near("left source, left ear louder by dB", ild, 16, 3);
  near("right source mirrors it", 10 * std::log10(energy(right.r) / energy(right.l)), ild, 0.5);

  // The near ear hears a click from the side first.
  const Ears side = render(e, click(), at(90, 0), 1024);
  int bestLag = 0;
  double best = -1;
  for (int lag = -60; lag <= 60; ++lag) {
    double sum = 0;
    for (int i = 100; i < 900; ++i) {
      // Compare below 1.5 kHz by averaging neighbours; above it the ear uses level instead.
      double a = 0, b = 0;
      for (int k = 0; k < 16; ++k) { a += side.l[i - k]; b += side.r[i + lag - k]; }
      sum += a * b;
    }
    if (sum > best) { best = sum; bestLag = lag; }
  }
  near("left source, right ear later by ms", bestLag / 48.0, 0.75, 0.15);

  auto tone = [&](float azimuth, float elevation) {
    const Ears ears = render(e, click(), at(azimuth, elevation), 4096);
    const std::vector<float> l(ears.l.begin() + kLate, ears.l.end());
    return 10 * std::log10(band(l, 6000, 16000) / band(l, 300, 3000));
  };
  near("front is brighter than behind by dB", tone(0, 0) - tone(180, 0), 3.9, 0.5);
  near("above is brighter than front by dB", tone(0, 90) - tone(0, 0), 1.7, 0.5);

  // The first notch the outer ear cuts into the sound rises as a source rises
  // (Iida and others, Applied Acoustics 68, 2007). This catches up and down swapped.
  auto notch = [&](float elevation) {
    const Ears ears = render(e, click(), at(0, elevation), 4096);
    const std::vector<float> l(ears.l.begin() + kLate, ears.l.end());
    double lowest = 1e30, where = 0;
    for (double f = 5000; f <= 13000; f += 250) {
      const double v = band(l, f - 250, f + 250) * f;
      if (v < lowest) { lowest = v; where = f; }
    }
    return where;
  };
  const double below = notch(-40), level = notch(0), above = notch(40);
  std::printf("      notch at -40, 0, +40 degrees: %.0f, %.0f, %.0f Hz\n", below, level, above);
  expect(below < level && level < above, "up and down are the right way round");
}

static void alignment(Engine& e) {
  auto peak = [&](const std::vector<float>& x) {
    return int(std::max_element(x.begin(), x.end(), [](float a, float b) { return std::fabs(a) < std::fabs(b); }) - x.begin());
  };
  const Ears dry = render(e, click(), at(0, 0, Mode::Dry), 1024);
  const Ears filtered = render(e, click(), at(0, 0, Mode::Near), 1024);
  near("dry click arrives at", peak(dry.l), dryDelay() + kLate, 0);
  near("head-filtered click peaks at the same sample", peak(filtered.l), peak(dry.l), withHead ? 2 : 0);
  near("dry centre level in each ear", dry.l[peak(dry.l)], 0.5 * std::sqrt(0.5), 1e-6);

  const auto x = pink(32768, 0.02f);
  const double through = energy(kWeighted(render(e, x, at(0, 0, Mode::Near), 33024).l));
  const double plain = energy(kWeighted(render(e, x, at(0, 0, Mode::Dry), 33024).l));
  near("front sound is as loud filtered as dry, dB", 10 * std::log10(through / plain), 0, 0.3);
}

static void glide(Engine& e) {
  SourceParams p = at(0, 0, Mode::Dry);
  e.reset();
  e.setSource(0, 1, p);
  float l[kBlock], r[kBlock];
  std::vector<float> out;
  for (int b = 0; b < 40; ++b) {
    if (b == 10) { p.gain = 0; e.setSource(0, 1, p); }
    if (b == 20) { p.gain = 1; p.azimuth = kPi / 2; e.setSource(0, 1, p); }
    for (int i = 0; i < kBlock; ++i) e.input(0, 0)[i] = 0.5f;
    e.process(l, r);
    out.insert(out.end(), l, l + kBlock);
  }
  float step = 0;
  for (size_t i = 8 * kBlock; i + 1 < out.size(); ++i) step = std::max(step, std::fabs(out[i + 1] - out[i]));
  expect(step < 0.5f / kBlock, "gain and position changes never jump");
}

static void distance(Engine& e) {
  const auto x = noise(8192, 0.05f);
  auto level = [&](float metres, bool lock) {
    SourceParams p = at(0, 0, Mode::Dry, metres);
    p.lockLevel = lock;
    return 10 * std::log10(energy(render(e, x, p, 9600).l));
  };
  near("twice as far is 6 dB quieter", level(1, false) - level(2, false), 6.02, 0.05);
  near("closer than half a metre is no louder", level(0.3f, false) - level(0.5f, false), 0, 0.01);
  near("locked level does not change", level(1, true) - level(4, true), 0, 0.01);

  auto treble = [&](float metres) {
    SourceParams p = at(0, 0, Mode::Dry, metres);
    p.lockLevel = true;
    const Ears ears = render(e, click(), p, 4096);
    const std::vector<float> l(ears.l.begin() + kLate, ears.l.end());
    return 10 * std::log10(band(l, 8000, 16000) / band(l, 200, 1000));
  };
  near("air takes nothing away at 5 m", treble(5) - treble(1), 0, 0.01);
  expect(treble(10) - treble(1) < -6, "air softens the top at 10 m");
}

// A sound's level is its own, after its level setting, wherever it is placed.
static void levels(Engine& e) {
  float l[kBlock], r[kBlock], out[Engine::kLevels];
  e.reset();
  SourceParams p;
  p.gain = 0.5f;
  for (float distance : {1.f, 8.f}) {
    p.distance = distance;
    e.setSource(0, 1, p);
    e.takeLevels(out);
    for (int block = 0; block < 4; ++block) {
      for (int i = 0; i < kBlock; ++i) e.input(0, 0)[i] = block == 1 && i == 7 ? -0.8f : 0.1f;
      e.process(l, r);
    }
    e.takeLevels(out);
    expect(std::fabs(out[0] - 0.4f) < 1e-3f, "a level is the highest sample since it was last asked");
    expect(out[1] == 0, "a sound that is not there has no level");
  }
  expect(out[Engine::kMaxSources] == 0, "nothing comes back from a reverb nothing is sent to");
  FxSlot send;
  send.type = int(Fx::Reverb);
  e.setEffects(0, &send, 1);
  for (int block = 0; block < 40; ++block) {
    for (int i = 0; i < kBlock; ++i) e.input(0, 0)[i] = block < 2 ? 0.5f : 0.f;
    e.process(l, r);
  }
  e.takeLevels(out);
  expect(out[Engine::kMaxSources] > 0.01f, "the reverb's output has a level");
  e.setEffects(0, nullptr, 0);
  e.removeSource(0);
  e.takeLevels(out);
  expect(out[0] == 0, "asking takes the level away");
}

static void noAllocation(Engine& e) {
  e.reset();
  for (int i = 0; i < Engine::kMaxSources; ++i) {
    SourceParams p = at(float(i * 11), 0, Mode(i % 4), 1 + i % 7);
    e.setSource(i, 1 + i % 2, p);
  }
  float l[kBlock], r[kBlock];
  e.process(l, r);
  const long before = allocations;
  for (int b = 0; b < 200; ++b) {
    e.setSource(b % 32, 1 + (b % 32) % 2, at(float(b), 10, Mode(b % 4), 2));
    e.process(l, r);
    float out[Engine::kLevels];
    e.takeLevels(out);
  }
  near("allocations while processing", double(allocations - before), 0, 0);
  for (int i = 0; i < Engine::kMaxSources; ++i) e.removeSource(i);
}

static void shortFiltersHaveNoTail(Engine& e) {
  e.setShortFilters(true);
  const Ears ears = render(e, click(), at(0, 0, Mode::Room), 8192);
  double late = 0;
  const size_t after = size_t(kLate) + 1750;              // past the direct sound and the reflections
  for (size_t i = after; i < ears.l.size(); ++i) late += double(ears.l[i]) * ears.l[i];
  e.setShortFilters(false);
  const Ears full = render(e, click(), at(0, 0, Mode::Room), 8192);
  double lateFull = 0;
  for (size_t i = after; i < full.l.size(); ++i) lateFull += double(full.l[i]) * full.l[i];
  expect(late < 1e-12 && lateFull > 1e-5, "the short filters drop the room and only the room");
}

// Going to short filters and back must not replay anything from before.
static void shortFiltersComeBackClean(Engine& e) {
  SourceParams p = at(20, 0, Mode::Room);
  e.reset();
  e.setSource(0, 1, p);
  float l[kBlock], r[kBlock];
  const auto x = noise(100 * kBlock, 0.1f);
  double after = 0;
  for (int b = 0; b < 400; ++b) {
    if (b == 100) e.setShortFilters(true);
    if (b == 300) e.setShortFilters(false);
    for (int i = 0; i < kBlock; ++i) e.input(0, 0)[i] = b < 100 ? x[b * kBlock + i] : 0.f;
    e.process(l, r);
    if (b >= 300) for (int i = 0; i < kBlock; ++i) after += double(l[i]) * l[i];
  }
  expect(after < 1e-12, "the room restarts from silence");
}

// A filter that sat idle because nothing fed it carries on as if it had never stopped.
static void idleFiltersResume(Engine& e) {
  const auto x = noise(40 * kBlock, 0.1f);
  auto run = [&](bool earlier) {
    e.reset();
    float l[kBlock], r[kBlock];
    std::vector<float> out;
    for (int b = 0; b < 400; ++b) {
      SourceParams p = at(60, 0, Mode::Room);
      p.gain = b >= 40 && b < 250 ? 0.f : 1.f;
      e.setSource(0, 1, p);
      const int start = b < 40 ? 0 : 260;
      const bool sounding = (earlier && b < 40) || (b >= 260 && b < 300);
      for (int i = 0; i < kBlock; ++i) e.input(0, 0)[i] = sounding ? x[(b - start) * kBlock + i] : 0.f;
      e.process(l, r);
      if (b >= 260) out.insert(out.end(), l, l + kBlock);
    }
    return out;
  };
  const auto after = run(true), fresh = run(false);
  double worst = 0, peak = 0;
  for (size_t i = 0; i < after.size(); ++i) {
    worst = std::max(worst, double(std::fabs(after[i] - fresh[i])));
    peak = std::max(peak, double(std::fabs(fresh[i])));
  }
  expect(peak > 0.01 && worst < 1e-6, "filters that sat idle resume exactly");
}

static void badSettings(Engine& e) {
  e.reset();
  e.setSource(0, 1, at(0, 0));
  SourceParams p = at(0, 0);
  p.distance = std::nanf("");
  e.setSource(0, 1, p);
  float l[kBlock], r[kBlock];
  double total = 0;
  for (int b = 0; b < 8; ++b) {
    for (int i = 0; i < kBlock; ++i) e.input(0, 0)[i] = 0.1f;
    e.process(l, r);
    for (int i = 0; i < kBlock; ++i) total += double(l[i]) * l[i];
  }
  expect(std::isfinite(total) && total > 0, "a NaN setting is ignored");
}

// A path overrides the set position and follows song time.
static void paths(Engine& e) {
  const auto x = noise(4096, 0.05f);
  const PathPoint path[] = {{0, 0, 1, 0}, {1, 0, -1, 0}};   // from the left to the right
  auto balance = [&](double seconds) {
    e.reset();
    e.setSource(0, 1, at(0, 0));
    e.setPath(0, path, 2);
    e.setTime(seconds);
    float l[kBlock], r[kBlock];
    double left = 0, right = 0;
    for (int b = 0; b < 32; ++b) {
      for (int i = 0; i < kBlock; ++i) e.input(0, 0)[i] = x[b * kBlock + i];
      e.process(l, r);
      for (int i = 0; i < kBlock; ++i) { left += double(l[i]) * l[i]; right += double(r[i]) * r[i]; }
    }
    return 10 * std::log10(left / right);
  };
  const double start = balance(0), end = balance(1);
  expect(start > 10 && end < -10, "a recorded sound is where the song time says");
  e.setPath(0, path, 0);
  e.setTime(0);
}

// A path that would go through the head goes round it, unless it is told otherwise.
static void roundTheHead(Engine& e) {
  const PathPoint across[] = {{0, 1, 0, 0}, {2, -1, 0, 0}};   // from the front to the back
  float at_[3];
  pathAt(across, 2, 1, false, at_);
  expect(std::fabs(at_[0]) < 1e-3f && std::fabs(at_[2] - 1) < 1e-3f, "front to back goes over the top");
  pathAt(across, 2, 1, true, at_);
  expect(std::fabs(at_[0]) < 1e-3f && std::fabs(at_[2]) < 1e-3f, "unless it goes through");

  const PathPoint past[] = {{0, 1, 0.2f, 0}, {1, -2, 0.2f, 0}};
  bool round = true, evenly = true;
  for (int i = 0; i <= 100; ++i) {
    pathAt(past, 2, i / 100.0, false, at_);
    const float r = std::sqrt(at_[0] * at_[0] + at_[1] * at_[1] + at_[2] * at_[2]);
    const float want = std::hypot(1.f, 0.2f) + i / 100.f * (std::hypot(2.f, 0.2f) - std::hypot(1.f, 0.2f));
    round = round && std::fabs(at_[1]) <= r && std::fabs(at_[2]) < 1e-3f && at_[1] > 0;
    evenly = evenly && std::fabs(r - want) < 1e-3f;
  }
  expect(round, "a pass close by goes round on its own side");
  expect(evenly, "at the distance between its ends");

  // Catmull-Rom is left alone where the path keeps clear.
  const PathPoint clear[] = {{0, 1, 0, 0}, {1, 0, 1, 0}};
  float straight[3];
  pathAt(clear, 2, 0.5, false, at_);
  pathAt(clear, 2, 0.5, true, straight);
  expect(at_[0] == straight[0] && at_[1] == straight[1], "a path clear of the head keeps its shape");

  // The engine is told which: through the middle is closer, so louder.
  const auto x = noise(4096, 0.05f);
  auto level = [&](bool through) {
    e.reset();
    e.setSource(0, 1, at(0, 0));
    e.setPath(0, across, 2, through);
    e.setTime(1);
    float l[kBlock], r[kBlock];
    double total = 0;
    for (int b = 0; b < 32; ++b) {
      for (int i = 0; i < kBlock; ++i) e.input(0, 0)[i] = x[b * kBlock + i];
      e.process(l, r);
      for (int i = 0; i < kBlock; ++i) total += double(l[i]) * l[i];
    }
    return total;
  };
  expect(level(true) > 2 * level(false), "the engine takes the choice");
  e.setPath(0, across, 0);
  e.setTime(0);
}

// The plan's own figure: a layout narrows what the ears hear compared with a free sound.
static void layouts(Engine& e) {
  const auto x = noise(8192, 0.05f);
  auto ild = [&](Layout layout) {
    e.setLayout(layout);
    const Ears ears = render(e, x, at(60, 0), 9600);
    return 10 * std::log10(energy(ears.l) / energy(ears.r));
  };
  const double free = ild(Layout::Free), speakers = ild(Layout::Surround71);
  e.setLayout(Layout::Free);
  std::printf("      at 60 degrees: %.1f dB between the ears free, %.1f dB from 7.1 speakers\n", free, speakers);
  expect(free - speakers > 1, "speakers at 30 and 90 give less difference than a free sound at 60");
}

static void repeatable(Engine& e) {
  const auto x = noise(4096, 0.2f);
  const SourceParams p = at(70, 30, Mode::Room, 3, 86);
  const Ears a = render(e, x, p, 8192), b = render(e, x, p, 8192);
  expect(std::memcmp(a.l.data(), b.l.data(), a.l.size() * 4) == 0 &&
         std::memcmp(a.r.data(), b.r.data(), a.r.size() * 4) == 0,
         "the same settings give the same samples after a reset");
}

// Near has 0.4 of Room's room, and Far 4 dB more of it with duller direct sound. Past the
// direct sound only the room is heard, so its level can be compared alone.
static void modes(Engine& e) {
  auto tail = [&](Mode mode, float room) {
    SourceParams p = at(0, 0, mode);
    p.room = room;
    const Ears ears = render(e, click(), p, 12000);
    double sum = 0;
    for (size_t i = 3000; i < ears.l.size(); ++i) sum += double(ears.l[i]) * ears.l[i];
    return sum;
  };
  const double whole = tail(Mode::Room, 1);
  near("near has this much of the room, dB", 10 * std::log10(tail(Mode::Near, 1) / whole),
       20 * std::log10(Engine::kNearRoom), 0.05);
  near("far has this much more, dB", 10 * std::log10(tail(Mode::Far, 1) / whole), 4, 0.05);
  near("the room amount scales it, dB", 10 * std::log10(tail(Mode::Room, 0.5f) / whole), -6.02, 0.05);
  expect(tail(Mode::Near, 0) < 1e-12, "with no room, near is the direct sound alone");

  // The direct sound of a far object 4 m away loses treble as if it were 8 m away.
  auto treble = [&](Mode mode) {
    SourceParams p = at(0, 0, mode, 4);
    p.room = 0;
    p.lockLevel = true;
    const Ears ears = render(e, click(), p, 1024);
    double sum = 0;
    for (size_t i = 1; i < ears.l.size(); ++i) {
      const double step = double(ears.l[i]) - ears.l[i - 1];
      sum += step * step;
    }
    return sum;
  };
  expect(10 * std::log10(treble(Mode::Far) / treble(Mode::Near)) < -1, "far is duller than near at the same place");

  // A width opens a mono sound out: the two ears no longer hear the same thing.
  auto unlike = [&](float width) {
    const Ears ears = render(e, noise(8192, 0.05f), at(0, 0, Mode::Room, 1, width), 9000);
    double difference = 0, total = 0;
    for (size_t i = 0; i < ears.l.size(); ++i) {
      difference += double(ears.l[i] - ears.r[i]) * (ears.l[i] - ears.r[i]);
      total += double(ears.l[i]) * ears.l[i] + double(ears.r[i]) * ears.r[i];
    }
    return difference / total;
  };
  expect(unlike(90) > 3 * unlike(0), "a wide mono sound differs between the ears");
}

static void behaviour(Engine& e) {
  modes(e);
  alignment(e);
  glide(e);
  distance(e);
  noAllocation(e);
  shortFiltersHaveNoTail(e);
  shortFiltersComeBackClean(e);
  idleFiltersResume(e);
  badSettings(e);
  paths(e);
  layouts(e);
  repeatable(e);
  levels(e);
  roundTheHead(e);
}

int main() {
  std::printf("field renderer\n");
  auto field = makeEngine();
  matchesReference(*field);
  directions(*field);
  behaviour(*field);
  std::printf("head filters\n");
  withHead = true;
  auto heads = makeEngine();
  behaviour(*heads);
  return result();
}
