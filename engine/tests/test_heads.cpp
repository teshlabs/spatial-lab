// The head filters and the voice pool: every direction lands where the measurement says, for
// every head, and movement, the pool and the room's timing behave.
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
static constexpr int kLate = Engine::latency();
static constexpr double kTwoPi = 2 * 3.141592653589793;

static std::unique_ptr<Engine> makeEngine(const HeadData& head) {
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  e->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
  return e;
}

struct Ears { std::vector<float> l, r; };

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

// Renders one mono sound; `move` may change its settings before each block.
template <typename Move>
static Ears render(Engine& e, const std::vector<float>& x, SourceParams p, int length, Move move) {
  Ears out;
  e.reset();
  float l[kBlock], r[kBlock];
  for (int b = 0; b * kBlock < length; ++b) {
    move(b, p);
    e.setSource(0, 1, p);
    for (int i = 0; i < kBlock; ++i) {
      const size_t n = size_t(b) * kBlock + i;
      e.input(0, 0)[i] = n < x.size() ? x[n] : 0.f;
    }
    e.process(l, r);
    out.l.insert(out.l.end(), l, l + kBlock);
    out.r.insert(out.r.end(), r, r + kBlock);
  }
  e.removeSource(0);
  return out;
}

static Ears render(Engine& e, const std::vector<float>& x, const SourceParams& p, int length) {
  return render(e, x, p, length, [](int, SourceParams&) {});
}

static std::vector<float> noise(int n, float level) {
  Noise source;
  std::vector<float> x(n);
  for (float& v : x) v = level * source.next();
  return x;
}

static std::vector<float> click() { return std::vector<float>{0.5f}; }

static double energy(const std::vector<float>& x, size_t from = 0) {
  double e = 0;
  for (size_t i = from; i < x.size(); ++i) e += double(x[i]) * x[i];
  return e;
}

// Energy of an impulse response between two frequencies, weighted like pink noise.
static double band(const std::vector<float>& x, double lo, double hi) {
  const int n = 2048;
  double total = 0;
  for (int k = int(lo * n / 48000); k < int(hi * n / 48000); ++k) {
    double re = 0, im = 0;
    for (int i = 0; i < n && i + kLate < int(x.size()); ++i) {
      re += x[size_t(i) + kLate] * std::cos(kTwoPi * k * i / n);
      im += x[size_t(i) + kLate] * std::sin(kTwoPi * k * i / n);
    }
    total += (re * re + im * im) / k;
  }
  return total;
}

// The measured pair closest to a direction, found the slow way.
static const int16_t* measured(const HeadData& head, float azimuth, float elevation) {
  const float want[3] = {std::cos(azimuth) * std::cos(elevation), std::sin(azimuth) * std::cos(elevation),
                         std::sin(elevation)};
  int best = 0;
  float closest = -2;
  for (int d = 0; d < head.count; ++d) {
    const float along = head.directions[3 * d] * want[0] + head.directions[3 * d + 1] * want[1] +
                        head.directions[3 * d + 2] * want[2];
    if (along > closest) { closest = along; best = d; }
  }
  return head.taps.data() + size_t(best) * 2 * Head::kTaps;
}

static std::vector<double> convolve(const std::vector<float>& x, const int16_t* taps, float scale, int n) {
  std::vector<double> out(size_t(n), 0.0);
  for (int i = 0; i < n; ++i)
    for (int k = 0; k < Head::kTaps && k <= i; ++k)
      if (i - k < int(x.size())) out[size_t(i)] += double(taps[k]) * scale * x[size_t(i - k)];
  return out;
}

// The one gain that best turns `want` into `got`, and how far off that leaves it.
static double fit(const std::vector<float>& got, const std::vector<double>& want, double& gain) {
  double cross = 0, power = 0;
  for (size_t i = 0; i < want.size(); ++i) {
    cross += got[i + kLate] * want[i];
    power += want[i] * want[i];
  }
  gain = cross / power;
  double error = 0, signal = 0;
  for (size_t i = 0; i < want.size(); ++i) {
    const double w = gain * want[i];
    error += (got[i + kLate] - w) * (got[i + kLate] - w);
    signal += w * w;
  }
  return 10 * std::log10(error / signal + 1e-30);
}

// A still sound is exactly the measured pair for the nearest direction, at one level.
static void exactDirections(Engine& e, const HeadData& head, const char* name) {
  const auto x = noise(12 * kBlock, 0.05f);
  const float places[][2] = {{0, 0}, {180, 0}, {90, 0}, {-90, 0}, {0, 90}, {0, -90},
                             {37, 21}, {-123, -33}, {71, 52}, {-5, 4}};
  double worst = -200, low = 1e9, high = 0;
  for (const auto& place : places) {
    const SourceParams p = at(place[0], place[1]);
    const Ears got = render(e, x, p, 12 * kBlock + kLate);
    const int16_t* taps = measured(head, p.azimuth, p.elevation);
    for (int ear = 0; ear < 2; ++ear) {
      double gain;
      const auto want = convolve(x, taps + ear * Head::kTaps, head.scale, 12 * kBlock);
      worst = std::max(worst, fit(ear == 0 ? got.l : got.r, want, gain));
      low = std::min(low, gain);
      high = std::max(high, gain);
    }
  }
  std::printf("      %s: worst error %.1f dB, level %.4f to %.4f\n", name, worst, low, high);
  expect(worst < -100, "a still sound matches plain convolution with the measured filters");
  near("every direction is at the same level", high / low, 1, 1e-4);
}

// Left and right, front and back, up and down, heard by their cues. `through` says how.
static void cues(Engine& e, const char* name, const char* through, bool floor) {
  auto ears = [&](float az, float el) { return render(e, click(), at(az, el), 2048 + kLate); };
  const Ears left = ears(90, 0), right = ears(-90, 0);
  const Ears ahead = ears(0, 0), behind = ears(180, 0), above = ears(0, 90), below = ears(0, -90);
  const double leftIld = 10 * std::log10(energy(left.l) / energy(left.r));
  const double rightIld = 10 * std::log10(energy(right.r) / energy(right.l));
  const double front = 10 * std::log10(band(ahead.l, 3000, 6000) / band(behind.l, 3000, 6000));
  const double up = 10 * std::log10(band(above.l, 7000, 10000) / band(ahead.l, 7000, 10000));
  const double upDown = 10 * std::log10(band(above.l, 7000, 10000) / band(below.l, 7000, 10000));
  std::printf("      %s %s: left %.1f, right %.1f, front over back %.1f, above over ahead %.1f, above over below %.1f dB\n",
              name, through, leftIld, rightIld, front, up, upDown);
  expect(leftIld > 8 && rightIld > 8, "left and right land in the near ear");
  near("the two sides mirror", leftIld, rightIld, 0.3);
  expect(front > 1.5, "ahead is brighter than behind");
  expect(up > 3, "overhead is told from ahead");
  // The speaker layouts have nothing below ear level.
  if (floor) expect(upDown > 3, "overhead is told from below");
}

// The click reaches the nearer ear first.
static void timeBetweenEars(Engine& e) {
  const Ears side = render(e, click(), at(90, 0), 1024);
  auto first = [](const std::vector<float>& x) {
    float peak = 0;
    for (float v : x) peak = std::max(peak, std::fabs(v));
    for (size_t i = 0; i < x.size(); ++i)
      if (std::fabs(x[i]) > 0.3f * peak) return int(i);
    return -1;
  };
  near("from the left, the right ear hears it later by ms", (first(side.r) - first(side.l)) / 48.0, 0.65, 0.2);
}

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

static void loudness(Engine& e) {
  const auto x = pink(48000, 0.02f);
  auto lufs = [&](Mode mode) {
    const Ears ears = render(e, x, at(0, 0, mode), 48000);
    LoudnessMeter meter;
    meter.push(ears.l.data(), ears.r.data(), int(ears.l.size()));
    return meter.integrated();
  };
  near("ahead is as loud through the head as dry, LU", lufs(Mode::Near) - lufs(Mode::Dry), 0, 0.3);
}

static void timing(Engine& e) {
  auto peak = [&](const std::vector<float>& x) {
    return int(std::max_element(x.begin(), x.end(), [](float a, float b) { return std::fabs(a) < std::fabs(b); }) - x.begin());
  };
  const Ears dry = render(e, click(), at(0, 0, Mode::Dry), 1024);
  const Ears head = render(e, click(), at(0, 0), 1024);
  near("a dry click arrives at", peak(dry.l), Engine::kDryDelay + kLate, 0);
  near("the filtered click peaks with it", peak(head.l), peak(dry.l), 2);
  // Through the field, as overflow and the room's reflections do.
  e.setLayout(Layout::Surround51);
  const Ears speaker = render(e, click(), at(0, 0), 1024);
  e.setLayout(Layout::Free);
  near("the centre speaker is the head's own filter", peak(speaker.l), peak(head.l), 0);
}

// The room's tail keeps its place against the direct sound: both start 96 samples sooner.
static void tailTiming(Engine& e) {
  const Ears after = render(e, click(), at(0, 0, Mode::Room), 12000);
  e.setRenderer(Renderer::Field);
  const Ears before = render(e, click(), at(0, 0, Mode::Room), 12000);
  e.setRenderer(Renderer::Heads);
  double error = 0, signal = 0;
  // Past the reflections, only the tail is left.
  for (size_t i = 3000; i + Engine::kTailLead < before.l.size(); ++i) {
    const double d = double(after.l[i]) - before.l[i + Engine::kTailLead];
    error += d * d;
    signal += double(before.l[i + Engine::kTailLead]) * before.l[i + Engine::kTailLead];
  }
  expect(signal > 1e-6 && 10 * std::log10(error / signal) < -90, "the tail is the old one, 96 samples sooner");
}

// A sound that jumps to a new direction fades from one pair of filters to the other in a block.
static void crossFade(Engine& e, const HeadData& head) {
  const auto x = noise(16 * kBlock, 0.05f);
  const int change = 8;
  SourceParams start = at(60, 0);
  start.lockLevel = true;
  const Ears got = render(e, x, start, 16 * kBlock, [&](int b, SourceParams& p) {
    if (b >= change) p.azimuth = -60 * kPi / 180;
  });
  // The position glides towards the new place, so the first block moves part of the way.
  float pos[3] = {std::cos(60 * kPi / 180), std::sin(60 * kPi / 180), 0};
  const float step = 1.f - std::exp(-float(kBlock) / (48000 * 0.025f));
  pos[1] += step * (-pos[1] - pos[1]);
  const auto from = convolve(x, measured(head, 60 * kPi / 180, 0), head.scale, 16 * kBlock);
  const auto to = convolve(x, measured(head, std::atan2(pos[1], pos[0]), 0), head.scale, 16 * kBlock);
  double gain;
  fit(got.l, std::vector<double>(from.begin(), from.begin() + change * kBlock), gain);
  double error = 0, signal = 0;
  for (int i = 0; i < kBlock; ++i) {
    const size_t n = size_t(change) * kBlock + i;
    const double t = double(i + 1) / kBlock;
    const double want = gain * ((1 - t) * from[n] + t * to[n]);
    error += (got.l[n + kLate] - want) * (got.l[n + kLate] - want);
    signal += want * want;
  }
  const double db = 10 * std::log10(error / signal);
  std::printf("      cross-fade: error %.1f dB under the signal\n", -db);
  expect(db < -90, "a change of direction is a cross-fade of the two filters");
}

// Sweeping round the head in 50 ms makes no step larger than the sweep done slowly.
static void movingMakesNoClick(Engine& e) {
  std::vector<float> x(48000);
  for (size_t i = 0; i < x.size(); ++i) x[i] = 0.25f * float(std::sin(kTwoPi * 440 * double(i) / 48000));
  auto largest = [&](int blocks) {
    SourceParams start = at(-90, 0);
    start.lockLevel = true;
    const Ears ears = render(e, x, start, 48000, [&](int b, SourceParams& p) {
      const float t = std::min(1.f, std::max(0.f, float(b - 40) / float(blocks)));
      p.azimuth = (-90 + 180 * t) * kPi / 180;
    });
    // The second difference shows a corner or a jump that the first would hide under the tone.
    float step = 0;
    for (size_t i = 4000; i + 1 < ears.l.size(); ++i)
      step = std::max(step, std::fabs(ears.l[i + 1] - 2 * ears.l[i] + ears.l[i - 1]));
    return step;
  };
  const float slow = largest(300), fast = largest(19);
  std::printf("      sharpest corner: %.5f slow, %.5f fast\n", slow, fast);
  expect(fast < 1.2f * slow, "a fast sweep has no click");
}

static void pool(Engine& e) {
  e.reset();
  float l[kBlock], r[kBlock];
  auto run = [&](int sounds, int blocks) {
    for (int b = 0; b < blocks; ++b) {
      for (int i = 0; i < Engine::kMaxSources; ++i) {
        if (i >= sounds) continue;
        e.setSource(i, 2, at(float(i * 7 + b), 0));
        for (int c = 0; c < 2; ++c)
          for (int k = 0; k < kBlock; ++k) e.input(i, c)[k] = 0.001f;
      }
      e.process(l, r);
    }
  };
  // Every voice holds one side of a stereo sound; one sound more has nowhere to go.
  constexpr int kFit = VoicePool::kVoices / 2;
  static_assert(kFit < Engine::kMaxSources);
  run(kFit, 4);
  near("128 stereo sounds fit the pool", e.overflow(), 0, 0);
  run(kFit + 1, 1);
  near("one more sends both its sides to the field", e.overflow(), 2, 0);
  const long before = allocations;
  run(kFit + 1, 50);
  near("it stays there", e.overflow(), 2, 0);
  e.removeSource(0);
  near("allocations while voices come and go", double(allocations - before), 0, 0);
  // A sound that falls silent gives its voices back, and a new one takes them.
  SourceParams off = at(0, 0);
  off.gain = 0;
  e.setSource(1, 2, off);
  for (int b = 0; b < 8; ++b) e.process(l, r);
  e.removeSource(kFit);
  e.setSource(kFit, 2, at(30, 0));
  e.process(l, r);
  near("freed voices are used again", e.overflow(), 0, 0);
  for (int i = 0; i < Engine::kMaxSources; ++i) e.removeSource(i);
}

// A sound beyond the pool comes through the field from the same side at about the same level.
static void overflowSoundsRight(Engine& e) {
  const auto x = noise(8192, 0.05f);
  auto measure = [&](int others) {
    e.reset();
    float l[kBlock], r[kBlock];
    double left = 0, right = 0;
    for (int b = 0; b < 64; ++b) {
      for (int i = 1; i <= others; ++i) e.setSource(i, 2, at(0, 0));
      e.setSource(0, 1, at(70, 0));
      for (int i = 0; i < kBlock; ++i) e.input(0, 0)[i] = x[size_t(b) * kBlock + i];
      for (int s = 1; s <= others; ++s)
        for (int c = 0; c < 2; ++c) std::fill(e.input(s, c), e.input(s, c) + kBlock, 0.f);
      e.process(l, r);
      for (int i = 0; i < kBlock; ++i) { left += double(l[i]) * l[i]; right += double(r[i]) * r[i]; }
    }
    for (int i = 0; i <= others; ++i) e.removeSource(i);
    return std::make_pair(10 * std::log10(left), 10 * std::log10(right));
  };
  // 48 silent stereo sounds take no voices until they make a level, so fill them first.
  const auto own = measure(0);
  e.reset();
  float l[kBlock], r[kBlock];
  for (int i = 1; i <= 48; ++i) e.setSource(i, 2, at(0, 0));
  e.setSource(0, 1, at(70, 0));
  double left = 0, right = 0;
  for (int b = 0; b < 64; ++b) {
    for (int s = 0; s <= 48; ++s)
      for (int c = 0; c < 2; ++c) std::fill(e.input(s, c), e.input(s, c) + kBlock, 0.f);
    for (int i = 0; i < kBlock; ++i) e.input(48, 0)[i] = 0;
    e.process(l, r);
  }
  near("the last sounds are in the field", e.overflow(), 1, 1);
  for (int b = 0; b < 64; ++b) {
    e.setSource(48, 2, at(70, 0));
    for (int i = 0; i < kBlock; ++i) e.input(48, 0)[i] = e.input(48, 1)[i] = 0.5f * x[size_t(b) * kBlock + i];
    e.process(l, r);
    for (int i = 0; i < kBlock; ++i) { left += double(l[i]) * l[i]; right += double(r[i]) * r[i]; }
  }
  for (int i = 0; i <= 48; ++i) e.removeSource(i);
  near("through the field, the near ear is as loud, dB", 10 * std::log10(left) - own.first, 0, 3);
  expect(10 * std::log10(left / right) > 8, "through the field, left is still left");
}

static void repeatable(Engine& e) {
  const auto x = noise(4096, 0.2f);
  auto move = [](int b, SourceParams& p) { p.azimuth = float(b) * 0.1f; };
  const Ears a = render(e, x, at(0, 30, Mode::Room, 3, 90), 8192, move);
  const Ears b = render(e, x, at(0, 30, Mode::Room, 3, 90), 8192, move);
  expect(std::memcmp(a.l.data(), b.l.data(), a.l.size() * 4) == 0 &&
         std::memcmp(a.r.data(), b.r.data(), a.r.size() * 4) == 0,
         "the same movement gives the same samples after a reset");
}

// A sound in an environment: direct as before, then its space.
static void environments(Engine& e) {
  const float studio[Engine::kEnvironment] = {3.5f, 4.5f, 3.5f, 3.5f, 2.8f, 1.2f, 0.55f, 0.45f, 0.35f};
  const std::vector<float> click = [] {
    std::vector<float> x(48000, 0.f);
    x[0] = 1;
    return x;
  }();
  const auto energy = [](const std::vector<float>& x, int from, int to) {
    double sum = 0;
    for (int i = from; i < to; ++i) sum += double(x[size_t(i)]) * x[size_t(i)];
    return sum;
  };
  const Ears bare = render(e, click, at(60, 0), 48000);
  e.setEnvironment(studio);
  const Ears in = render(e, click, at(60, 0, Mode::Room), 48000);
  // Nothing arrives from a wall in the first 2 ms, so the direct sound stands as it did.
  double changed = 0;
  for (int i = 0; i < 96; ++i) changed = std::max(changed, double(std::fabs(in.l[size_t(i)] - bare.l[size_t(i)])));
  near("the direct sound is untouched", changed, 0, 0.02);
  expect(energy(in.l, 250, 2400) > 1e-4, "reflections follow it");
  expect(energy(in.l, 9600, 19200) > 1e-6, "and a tail");
  expect(energy(in.l, 24000, 48000) < energy(in.l, 2400, 24000) / 30, "which dies away");
  // From the other side of the room the reflections are others.
  const Ears right = render(e, click, at(-60, 0, Mode::Room), 48000);
  // The tail differs between the ears by design, so the two are compared by their energy.
  near("a mirrored place in a room with even sides sounds mirrored, dB",
       10 * std::log10(energy(in.l, 0, 4800) / energy(right.r, 0, 4800)), 0, 1);
  const long before = allocations;
  float l[kBlock], r[kBlock];
  for (int b = 0; b < 200; ++b) {
    for (int i = 0; i < 100; ++i) {
      e.setSource(i, 2, at(float(i * 11 + b), 10, Mode::Room, 2));
      for (int c = 0; c < 2; ++c)
        for (int k = 0; k < kBlock; ++k) e.input(i, c)[k] = 0.001f;
    }
    e.process(l, r);
  }
  near("a hundred moving sounds in a room allocate nothing", double(allocations - before), 0, 0);
  e.setEnvironment(nullptr);
  for (int i = 0; i < Engine::kMaxSources; ++i) e.removeSource(i);
}

int main() {
  for (const char* name : kHeadNames) {
    const HeadData head(name);
    std::printf("head %s\n", name);
    auto e = makeEngine(head);
    exactDirections(*e, head, name);
    cues(*e, name, "voices", true);
    e->setLayout(Layout::Immersive714);
    cues(*e, name, "speakers", false);
    e->setLayout(Layout::Free);
    timeBetweenEars(*e);
    loudness(*e);
    timing(*e);
    if (std::strcmp(name, "D1") == 0) {
      tailTiming(*e);
      crossFade(*e, head);
      movingMakesNoClick(*e);
      pool(*e);
      overflowSoundsRight(*e);
      repeatable(*e);
      environments(*e);
    }
  }
  return result();
}
