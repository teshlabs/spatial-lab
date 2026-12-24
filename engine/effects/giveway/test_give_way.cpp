#include <algorithm>
#include <memory>
#include <vector>
#include "../../engine.h"
#include "../../tests/check.h"
#include "../../tests/filters.h"

static const Filters filters;

struct Ears { std::vector<float> l, r; };

static std::vector<float> sine(float hz, float level, int n) {
  std::vector<float> x(n);
  for (int i = 0; i < n; ++i) x[i] = level * std::sin(2 * kPi * hz * float(i) / 48000);
  return x;
}

// The voice speaks from sample 48000 to 96000.
constexpr int kFrom = 48000, kTo = 96000;

// Down, dip, dip pitch, aside, sense, hold, gives in, comes back.
struct Give {
  float down = -12, dip = 0, pitch = 2000, aside = 0, sense = -40, hold = 100, in = 40, back = 200;
  bool on = true;
};

// Music in sound 0, a voice in sound 1. The voice is heard at a level far below the music, so
// what is measured is the music. The host's part is played here: the voice is also fed ahead.
static Ears run(Engine& e, const Give* give, float musicHz, bool speaks, float musicAzimuth = 0) {
  e.reset();
  SourceParams music;
  music.mode = Mode::Dry;
  SourceParams voice = music;
  voice.gain = 1;
  music.azimuth = musicAzimuth;
  e.setSource(0, 1, music);
  e.setSource(1, 1, voice);
  FxSlot slot;
  if (give) {
    slot.type = int(Fx::GiveWay);
    slot.on = give->on;
    const float p[] = {give->down, give->dip, give->pitch, give->aside, give->sense, give->hold, give->in, give->back, 1};
    std::copy(std::begin(p), std::end(p), slot.p);
  }
  e.setEffects(0, &slot, give ? 1 : 0);
  const auto m = sine(musicHz, 0.1f, 48000 * 4);
  const auto v = sine(440, 0.05f, 48000);
  const auto spoken = [&](int at) { return speaks && at >= kFrom && at < kTo ? v[size_t(at) % 48000] : 0.f; };
  Ears out;
  float l[kBlock], r[kBlock];
  const int ahead = e.keyAhead(1);
  for (int done = 0; done < ahead; done += kBlock) {
    for (int i = 0; i < kBlock; ++i) e.key(1, 0)[i] = spoken(done + i);
    e.pushKey(1);
  }
  for (int at = 0; at + kBlock <= int(m.size()); at += kBlock) {
    for (int i = 0; i < kBlock; ++i) {
      e.input(0, 0)[i] = m[size_t(at + i)];
      e.input(1, 0)[i] = spoken(at + i) * 0.01f;
      if (ahead >= 0) e.key(1, 0)[i] = spoken(at + ahead + i);
    }
    e.process(l, r);
    out.l.insert(out.l.end(), l, l + kBlock);
    out.r.insert(out.r.end(), r, r + kBlock);
  }
  return out;
}

// The level of one frequency over `n` samples, in dB.
static double level(const std::vector<float>& x, int from, int n, double hz) {
  double re = 0, im = 0;
  for (int i = 0; i < n; ++i) {
    const double a = 2 * 3.141592653589793 * hz * i / 48000;
    re += x[size_t(from + i)] * std::cos(a);
    im += x[size_t(from + i)] * std::sin(a);
  }
  return 10 * std::log10(re * re + im * im);
}

// How far the music is from untouched over four periods of the sine from `at`, in dB. The output
// is Engine::latency() and the dry path's delay behind the input.
static double under(const Ears& with, const Ears& without, int at, double hz = 1000) {
  const int late = Engine::latency() + Engine::kFieldDryDelay;   // no head is set here
  const int n = int(48000 / hz) * 4;
  return level(with.l, at + late, n, hz) - level(without.l, at + late, n, hz);
}

int main() {
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  const Ears plain = run(*e, nullptr, 1000, true);

  Give g;
  const Ears down = run(*e, &g, 1000, true);
  near("turned down while the voice speaks, dB", under(down, plain, 70000), -12, 0.05);
  near("untouched well before it", under(down, plain, 30000), 0, 0.01);
  // Gives in over 40 ms before the first word: half way 20 ms before it, all the way at it.
  near("half way, half of Gives in ahead of the voice, dB", under(down, plain, kFrom - 960 - 96), -6, 1.2);
  near("all the way as the voice starts, dB", under(down, plain, kFrom), -12, 0.3);
  near("not begun before that, dB", under(down, plain, kFrom - 1920 - 512), 0, 0.05);
  // Held for 100 ms after the last word, then back over 200 ms.
  near("held after the voice stops, dB", under(down, plain, kTo + 4000), -12, 0.1);
  near("half way back half of Comes back later, dB", under(down, plain, kTo + 4800 + 4800), -6, 1.2);
  near("back after it, dB", under(down, plain, kTo + 4800 + 9600 + 960), 0, 0.05);

  Give slow = g;
  slow.in = 200;
  slow.back = 2000;
  const Ears gently = run(*e, &slow, 1000, true);
  near("Gives in of 200 ms: half way 100 ms ahead, dB", under(gently, plain, kFrom - 4800 - 96), -6, 0.8);
  near("Comes back of 2000 ms: half way a second after the hold, dB", under(gently, plain, kTo + 4800 + 48000), -6, 0.5);

  Give quiet = g;
  quiet.sense = -20;
  const Ears unheard = run(*e, &quiet, 1000, true);
  near("a voice below Sense is not given way to, dB", under(unheard, plain, 70000), 0, 0.001);

  Give dip = g;
  dip.down = 0;
  dip.dip = -9;
  dip.pitch = 3000;
  const Ears dipped = run(*e, &dip, 3000, true), flat = run(*e, nullptr, 3000, true);
  near("dipped at the pitch set, dB", level(dipped.l, 62000, 24000, 3000) - level(flat.l, 62000, 24000, 3000), -9, 0.1);
  const Ears lowDip = run(*e, &dip, 100, true), low = run(*e, nullptr, 100, true);
  near("the bass is left alone, dB", level(lowDip.l, 62000, 24000, 100) - level(low.l, 62000, 24000, 100), 0, 0.1);

  // Moving aside, heard by the level difference between the ears on the dry path: a sound at
  // angle a has gains cos and sin of (1 - sin a) pi / 4.
  Give aside = g;
  aside.down = 0;
  aside.aside = 40;
  const float at = 30 * kPi / 180;
  const Ears moved = run(*e, &aside, 1000, true, at);
  const auto angle = [&](int from) {
    const double between = std::pow(10, (level(moved.r, from, 24000, 1000) - level(moved.l, from, 24000, 1000)) / 20);
    return std::asin(1 - std::atan(between) * 4 / 3.141592653589793) * 180 / 3.141592653589793;
  };
  near("where it was put, degrees", angle(12000), 30, 0.2);
  // 30 degrees from the voice moves 40 x (1 - 30/180) further.
  near("moved aside while the voice speaks, degrees", angle(62000), 30 + 40 * 5.0 / 6, 0.5);
  near("and back, degrees", angle(150000), 30, 0.2);

  Give all;
  all.dip = -15;
  all.aside = 60;
  const Ears silent = run(*e, &all, 1000, false, at), untouched = run(*e, nullptr, 1000, false, at);
  double worst = 0;
  for (size_t i = 0; i < silent.l.size(); ++i)
    worst = std::max(worst, double(std::max(std::fabs(silent.l[i] - untouched.l[i]), std::fabs(silent.r[i] - untouched.r[i]))));
  near("with the voice silent nothing changes", worst, 0, 1e-7);
  Give off = all;
  off.on = false;
  const Ears left = run(*e, &off, 1000, true, at), there = run(*e, nullptr, 1000, true, at);
  near("switched off it does nothing, dB", under(left, there, 70000), 0, 0.001);
  return result();
}
