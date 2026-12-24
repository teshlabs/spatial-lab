// Eko's echoes: when each arrives, how loud and how dull it is, and the memory behind them.
#include <algorithm>
#include <memory>
#include <vector>
#include "../../tests/check.h"
#include "eko.h"

struct Run {
  std::vector<float> echo[eko::kEchoes];
};

// Feeds `in`, then silence, for `length` samples.
static Run run(eko::Eko& d, const std::vector<float>& in, int length, const eko::Settings& s, int block = 128) {
  Run r;
  for (int at = 0; at < length; at += block) {
    float x[128] = {}, out[eko::kEchoes][128] = {};
    for (int i = 0; i < block && at + i < int(in.size()); ++i) x[i] = in[size_t(at + i)];
    d.process(x, block, s, out);
    for (int k = 0; k < eko::kEchoes; ++k) r.echo[k].insert(r.echo[k].end(), out[k], out[k] + block);
  }
  return r;
}

static int arrival(const std::vector<float>& x) {
  for (size_t i = 0; i < x.size(); ++i)
    if (std::fabs(x[i]) > 1e-4f) return int(i);
  return -1;
}

static double peak(const std::vector<float>& x) {
  double m = 0;
  for (float v : x) m = std::max(m, double(std::fabs(v)));
  return m;
}

static std::vector<float> tone(float hz, int length, float level) {
  std::vector<float> x(static_cast<size_t>(length));
  for (int i = 0; i < length; ++i) x[size_t(i)] = level * std::sin(2 * kPi * hz * float(i) / 48000.f);
  return x;
}

int main() {
  auto memory = std::make_unique<eko::Memory>();
  auto d = std::make_unique<eko::Eko>();
  d->attach(memory.get());
  eko::Settings s;
  s.timeMs = 100;
  s.count = 16;
  s.toneHz = 6000;

  const std::vector<float> click = {1.f};
  const Run plain = run(*d, click, 17 * 4800, s);
  double before = 1;
  bool onTime = true, duller = true;
  for (int k = 0; k < eko::kEchoes; ++k) {
    onTime = onTime && arrival(plain.echo[k]) == (k + 1) * 4800;
    const double now = plain.echo[k][size_t((k + 1) * 4800)];
    duller = duller && now < before;
    before = now;
  }
  expect(onTime, "sixteen echoes, each on time to the sample");
  expect(duller, "and each duller than the one before");

  s.count = 3;
  d->clear();
  const Run three = run(*d, click, 5 * 4800, s);
  expect(arrival(three.echo[2]) == 3 * 4800 && peak(three.echo[3]) == 0, "no more echoes than are asked for");

  // The longest setting: sixteen echoes two seconds apart.
  s.count = 16;
  s.timeMs = 2000;
  d->clear();
  const Run longest = run(*d, click, 33 * 48000, s);
  expect(arrival(longest.echo[15]) == 32 * 48000, "the last echo of the longest setting arrives after 32 s");
  expect(!d->starved() && memory->left() > eko::Memory::kPages / 2, "in under half the memory");

  // A short time hands the pages back.
  s.timeMs = 20;
  s.count = 2;
  d->clear();
  run(*d, tone(200, 48000, 0.5f), 10 * 48000, s);
  expect(eko::Memory::kPages - memory->left() <= 4, "a short delay holds a few pages however long it plays");
  d->clear();
  near("and hands all back when cleared", eko::Memory::kPages - memory->left(), 0, 0);

  // More than the memory holds: it says so and keeps going.
  s.timeMs = 2000;
  s.count = 16;
  std::vector<std::unique_ptr<eko::Eko>> many;
  for (int i = 0; i < 4; ++i) {
    many.push_back(std::make_unique<eko::Eko>());
    many.back()->attach(memory.get());
    run(*many.back(), tone(200, 48000, 0.5f), 34 * 48000, s);
  }
  expect(many.back()->starved() && !many.front()->starved(), "a full memory is reported by the line that could not have it");
  for (auto& e : many) e->clear();
  near("all pages come back", eko::Memory::kPages - memory->left(), 0, 0);

  // Dirt leaves quiet sound as it was and holds loud sound down.
  s = {};
  s.timeMs = 50;
  s.count = 1;
  s.toneHz = 20000;
  s.dirt = 1;
  d->clear();
  const double quiet = peak(run(*d, tone(300, 9600, 0.01f), 9600, s).echo[0]);
  d->clear();
  const double loud = peak(run(*d, tone(300, 9600, 1.f), 9600, s).echo[0]);
  near("dirt keeps small signals at their level, dB", 20 * std::log10(quiet / 0.01), 0, 0.2);
  expect(loud < 0.3, "and saturates loud ones");

  // Bass cut.
  s.dirt = 0;
  s.bassHz = 500;
  d->clear();
  const double low = peak(run(*d, tone(50, 48000, 0.5f), 48000, s).echo[0]);
  d->clear();
  const double high = peak(run(*d, tone(5000, 48000, 0.5f), 48000, s).echo[0]);
  expect(low < 0.07 && high > 0.4, "bass cut takes out the lows and leaves the highs");

  // Blur smears an echo without making it late.
  s.bassHz = 20;
  s.blur = 1;
  d->clear();
  const Run blurred = run(*d, click, 9600, s);
  expect(arrival(blurred.echo[0]) == 2400, "a blurred echo still arrives on time");
  int spread = 0;
  for (float v : blurred.echo[0]) spread += std::fabs(v) > 0.01f;
  expect(spread > 8, "and is spread out");

  // Duck: echoes of a loud steady sound drop, and come back when it stops.
  s.blur = 0;
  s.duckDb = 12;
  s.timeMs = 500;
  d->clear();
  const Run ducked = run(*d, tone(400, 48000, 0.5f), 72000, s);
  const auto most = [&](int from, int to) {
    double m = 0;
    for (int i = from; i < to; ++i) m = std::max(m, double(std::fabs(ducked.echo[0][size_t(i)])));
    return 20 * std::log10(m / 0.5);
  };
  near("echoes under the sound are ducked, dB", most(30000, 48000), -12, 0.5);
  expect(most(66000, 72000) > -2, "and come back after it");

  // Drift wavers the pitch by no more than asked.
  s.duckDb = 0;
  s.drift = 1;
  s.timeMs = 300;
  d->clear();
  const Run drifting = run(*d, tone(1000, 6 * 48000, 0.5f), 6 * 48000, s);
  double fastest = 0, slowest = 1e9, last = -1;
  const std::vector<float>& y = drifting.echo[0];
  for (size_t i = 24000; i + 1 < y.size(); ++i) {
    if (!(y[i] < 0 && y[i + 1] >= 0)) continue;
    const double cross = double(i) - y[i] / (y[i + 1] - y[i]);
    if (last >= 0) {
      fastest = std::max(fastest, 48000 / (cross - last));
      slowest = std::min(slowest, 48000 / (cross - last));
    }
    last = cross;
  }
  const double cents = 1200 * std::log2(fastest / slowest) / 2;
  near("drift at full wavers the pitch, cents either way", cents, 33, 12);

  // A change of time: tape glides through the pitches between, a jump does not.
  s.drift = 0;
  const auto swept = [&](bool jump) {
    d->clear();
    eko::Settings a = s;
    a.jump = jump;
    a.timeMs = 200;
    const std::vector<float> x = tone(1000, 3 * 48000, 0.5f);
    float out[eko::kEchoes][128];
    double step = 0, previous = 0;
    for (int at = 0; at + 128 <= int(x.size()); at += 128) {
      if (at >= 48000) a.timeMs = 230.3f;
      d->process(x.data() + at, 128, a, out);
      for (int i = 0; i < 128; ++i) {
        if (at > 24000) step = std::max(step, std::fabs(out[0][i] - previous));
        previous = out[0][i];
      }
    }
    return step / (0.5 * 2 * kPi * 1000 / 48000);
  };
  expect(swept(false) < 1.3, "a glide has no step steeper than the tone's own");
  expect(swept(true) < 1.3, "nor has a jump, which cross-fades");

  // The same from any block size.
  s.drift = 0.6f;
  s.dirt = 0.4f;
  s.blur = 0.5f;
  s.duckDb = 6;
  s.count = 4;
  s.timeMs = 77;
  d->clear();
  const Run big = run(*d, tone(330, 24000, 0.4f), 48000, s, 128);
  d->clear();
  const Run small = run(*d, tone(330, 24000, 0.4f), 48000, s, 32);
  expect(big.echo[3] == small.echo[3], "blocks of 32 give the same samples as blocks of 128");
  return result();
}
