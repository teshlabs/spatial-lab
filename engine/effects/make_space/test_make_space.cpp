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

// Music in sound 0, a voice in sound 1 that speaks from 1 s to 2 s. The voice is heard at a
// level far below the music, so what is measured is the music.
static Ears run(Engine& e, const MakeSpace& space, float musicHz, bool voiceSpeaks) {
  e.reset();
  e.setMakeSpace(space);
  SourceParams music;
  music.mode = Mode::Dry;
  SourceParams voice = music;
  voice.gain = 1;
  e.setSource(0, 1, music);
  e.setSource(1, 1, voice);
  const auto m = sine(musicHz, 0.1f, 48000 * 4);
  const auto v = sine(440, 0.01f, 48000);
  Ears out;
  float l[kBlock], r[kBlock];
  for (int at = 0; at + kBlock <= int(m.size()); at += kBlock) {
    for (int i = 0; i < kBlock; ++i) {
      const bool speaking = voiceSpeaks && at + i >= 48000 && at + i < 96000;
      e.input(0, 0)[i] = m[at + i];
      e.input(1, 0)[i] = speaking ? v[(at + i) % 48000] : 0.f;
    }
    e.process(l, r);
    out.l.insert(out.l.end(), l, l + kBlock);
    out.r.insert(out.r.end(), r, r + kBlock);
  }
  return out;
}

// The level of one frequency over half a second, in dB.
static double level(const std::vector<float>& x, double seconds, double hz) {
  const int from = int(seconds * 48000);
  double re = 0, im = 0;
  for (int i = 0; i < 24000; ++i) {
    const double a = 2 * 3.141592653589793 * hz * i / 48000;
    re += x[from + i] * std::cos(a);
    im += x[from + i] * std::sin(a);
  }
  return 10 * std::log10(re * re + im * im);
}

int main() {
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  MakeSpace off;
  MakeSpace with = off;
  with.voice = 1;

  with.mode = Space::Down;
  const Ears plain = run(*e, off, 1000, true), down = run(*e, with, 1000, true);
  near("turned down while the voice speaks, dB", level(down.l, 1.3, 1000) - level(plain.l, 1.3, 1000), -8, 0.1);
  near("untouched before it", level(down.l, 0.3, 1000) - level(plain.l, 0.3, 1000), 0, 0.01);
  near("and back after it", level(down.l, 3.4, 1000) - level(plain.l, 3.4, 1000), 0, 0.05);

  with.mode = Space::Dip;
  const Ears dip = run(*e, with, 2000, true), flat = run(*e, off, 2000, true);
  near("dipped at 2 kHz, dB", level(dip.l, 1.3, 2000) - level(flat.l, 1.3, 2000), -6, 0.1);
  const Ears lowDip = run(*e, with, 100, true), low = run(*e, off, 100, true);
  near("the bass is left alone, dB", level(lowDip.l, 1.3, 100) - level(low.l, 1.3, 100), 0, 0.1);

  with.mode = Space::Aside;
  const Ears aside = run(*e, with, 1000, true);
  const double before = level(aside.l, 0.3, 1000) - level(aside.r, 0.3, 1000);
  const double during = level(aside.l, 1.3, 1000) - level(aside.r, 1.3, 1000);
  near("in the middle until the voice starts, dB between ears", before, 0, 0.01);
  expect(std::fabs(during) > 3, "then to one side");

  with.mode = Space::DipAndAside;
  const Ears quiet = run(*e, with, 1000, false), untouched = run(*e, off, 1000, false);
  double worst = 0;
  for (size_t i = 0; i < quiet.l.size(); ++i) worst = std::max(worst, double(std::fabs(quiet.l[i] - untouched.l[i])));
  near("with the voice silent nothing changes", worst, 0, 1e-7);
  return result();
}
