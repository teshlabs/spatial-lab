#include <complex>
#include "../../tests/check.h"
#include "../../tests/tone.h"
#include "contour.h"

using namespace contour;

namespace {

constexpr double kTwoPi = 6.283185307179586;

double magnitude(const Biquad& s, double hz) {
  const std::complex<double> z = std::exp(std::complex<double>(0, -kTwoPi * hz / 48000));
  return std::abs((s.b0 + s.b1 * z + s.b2 * z * z) / (1.0 + s.a1 * z + s.a2 * z * z));
}

// The analogue curves written out again, so that the design is not checked against itself.
double analogDb(Shape shape, double f0, double db, double q, double hz) {
  const std::complex<double> s(0, hz / f0);
  const double a = std::pow(10.0, db / 40), r = std::sqrt(a);
  std::complex<double> h;
  switch (shape) {
    case Shape::Bell:      h = (s * s + s * a / q + 1.0) / (s * s + s / (a * q) + 1.0); break;
    case Shape::LowShelf:  h = a * (s * s + s * r / q + a) / (a * s * s + s * r / q + 1.0); break;
    case Shape::HighShelf: h = a * (a * s * s + s * r / q + 1.0) / (s * s + s * r / q + a); break;
    case Shape::Tilt:      h = (1.0 + s * a) / (a + s); break;
    case Shape::LowCut:    h = s * s / (s * s + s / q + 1.0); break;
    case Shape::HighCut:   h = 1.0 / (s * s + s / q + 1.0); break;
    case Shape::LowCut1:   h = s / (1.0 + s); break;
    default:               h = 1.0 / (1.0 + s); break;
  }
  return 20 * std::log10(std::abs(h));
}

// The worst difference from the analogue curve up to 16 kHz and up to 20 kHz, over a grid.
void grid(const char* name, Shape shape, std::initializer_list<double> gains, std::initializer_list<double> widths,
          double allow16, double allow20) {
  double worst16 = 0, worst20 = 0;
  for (double f0 : {10, 30, 100, 300, 1000, 3000, 6000, 10000, 14000, 18000, 22000})
    for (double q : widths)
      for (double db : gains) {
        Design design(shape, f0, db, q);
        Fit fit;
        design.solve(fit);
        const Biquad b = design.biquad(fit);
        for (int i = 0; i < 600; ++i) {
          const double hz = 10 * std::pow(2000.0, i / 599.0), want = analogDb(shape, f0, db, q, hz);
          if (want < -48) continue;
          const double off = std::fabs(20 * std::log10(magnitude(b, hz)) - want);
          if (hz <= 16000) worst16 = std::max(worst16, off);
          worst20 = std::max(worst20, off);
        }
      }
  std::printf("      %s: %.3f dB to 16 kHz, %.3f dB to 20 kHz\n", name, worst16, worst20);
  expect(worst16 <= allow16 && worst20 <= allow20, name);
}

struct Band11 {
  float on, type, hz, db, q, slope, threshold, range, attack, release, channels;
};

struct Settings {
  float p[kParams] = {};
  Settings() {
    for (int i = 0; i < kBands; ++i) band(i, {0, 0, 1000, 0, 0.71f, 12, -24, 0, 10, 120, 0});
  }
  Settings& band(int i, Band11 b) {
    std::memcpy(p + i * kBandParams, &b, sizeof b);
    return *this;
  }
};

// Runs a mono signal through in blocks.
std::vector<float> run(Contour& c, const std::vector<float>& in, int block = 128) {
  std::vector<float> out = in;
  for (size_t at = 0; at < out.size(); at += size_t(block)) {
    float* x[1] = {out.data() + at};
    c.process(x, 1, int(std::min(out.size() - at, size_t(block))));
  }
  return out;
}

std::vector<float> sine(double hz, double peak, int frames) {
  std::vector<float> x(static_cast<size_t>(frames));
  for (int i = 0; i < frames; ++i) x[size_t(i)] = float(peak * std::sin(kTwoPi * hz * i / 48000));
  return x;
}

double peakOf(const std::vector<float>& x, int from, int to) {
  double p = 0;
  for (int i = from; i < to; ++i) p = std::max(p, std::fabs(double(x[size_t(i)])));
  return p;
}

// Level a set of bands adds to a sine.
double heard(const Settings& s, double hz) {
  Contour c;
  c.set(s.p);
  const std::vector<float> in = sine(hz, 0.1, 96000), out = run(c, in);
  double a = 0, b = 0;
  for (int i = 48000; i < 96000; ++i) {
    a += double(in[size_t(i)]) * in[size_t(i)];
    b += double(out[size_t(i)]) * out[size_t(i)];
  }
  return 10 * std::log10(b / a);
}

}  // namespace

int main() {
  const std::initializer_list<double> gains = {-24, -12, -3, 3, 12, 24};
  grid("bell follows the analogue curve", Shape::Bell, gains, {0.1, 0.3, 0.7, 2, 8, 40}, 0.1, 0.5);
  grid("low shelf", Shape::LowShelf, gains, {0.3, 0.7, 1.4}, 0.1, 0.5);
  grid("high shelf", Shape::HighShelf, gains, {0.3, 0.7, 1.4}, 0.1, 0.5);
  grid("tilt", Shape::Tilt, {-24, -12, 12, 24}, {0.7}, 0.1, 0.5);
  grid("high cut", Shape::HighCut, {0}, {0.5, 0.7, 1.3, 4}, 0.1, 0.5);
  grid("low cut", Shape::LowCut, {0}, {0.5, 0.7, 1.3}, 0.1, 0.5);
  // One biquad cannot do better than this for a resonant low cut above 10 kHz (notes.md).
  grid("resonant low cut", Shape::LowCut, {0}, {4}, 0.25, 1.0);
  grid("6 dB cuts, low", Shape::LowCut1, {0}, {1}, 0.1, 0.5);
  grid("6 dB cuts, high", Shape::HighCut1, {0}, {1}, 0.1, 0.5);

  // The filters as run match the designs, and steeper cuts are Butterworth's.
  {
    Settings bell;
    bell.band(0, {1, 0, 3000, 9, 2, 12, -24, 0, 10, 120, 0});
    near("a bell at its centre", heard(bell, 3000), 9, 0.05);
    near("a bell far below it", heard(bell, 100), analogDb(Shape::Bell, 3000, 9, 2, 100), 0.05);
    Settings shelf;
    shelf.band(3, {1, 2, 4000, -8, 0.71f, 12, -24, 0, 10, 120, 0});
    near("a high shelf well above its corner", heard(shelf, 15000), analogDb(Shape::HighShelf, 4000, -8, 0.71, 15000), 0.1);
    Settings tilt;
    tilt.band(0, {1, 5, 1000, 12, 0.71f, 12, -24, 0, 10, 120, 0});
    near("a tilt lifts the top", heard(tilt, 15000), analogDb(Shape::Tilt, 1000, 12, 0.71, 15000), 0.1);
    near("and lowers the bottom", heard(tilt, 50), analogDb(Shape::Tilt, 1000, 12, 0.71, 50), 0.1);
    for (int slope : {6, 18, 24, 48}) {
      Settings cut;
      cut.band(0, {1, 3, 1000, 0, float(std::sqrt(0.5)), float(slope), -24, 0, 10, 120, 0});
      const int order = slope / 6;
      const double want = -10 * std::log10(1 + std::pow(2.0, 2 * order));
      char name[64];
      std::snprintf(name, sizeof name, "a %d dB low cut an octave below its corner", slope);
      near(name, heard(cut, 500), want, 0.3);
      std::snprintf(name, sizeof name, "and at its corner (%d dB)", slope);
      near(name, heard(cut, 1000), -3.01, 0.2);
    }
  }

  // At rest it adds nothing at all.
  {
    Noise noise;
    std::vector<float> in(48000);
    for (float& v : in) v = 0.5f * noise.next();
    Settings rest;
    rest.band(0, {1, 0, 1000, 0, 2, 12, -24, 0, 10, 120, 0}).band(5, {0, 3, 100, 0, 1, 48, -24, 0, 10, 120, 0});
    Contour c;
    c.set(rest.p);
    expect(run(c, in) == in, "bands at zero or off leave every bit as it was");
  }

  // A frequency that jumps does not burst.
  {
    Settings before, after;
    before.band(0, {1, 0, 100, 24, 8, 12, -24, 0, 10, 120, 0});
    after.band(0, {1, 0, 9000, 24, 8, 12, -24, 0, 10, 120, 0});
    Contour c;
    c.set(before.p);
    const std::vector<float> in = sine(1000, 0.25, 48000);
    std::vector<float> out = in;
    for (size_t at = 0; at < out.size(); at += 128) {
      if (at == 24064) c.set(after.p);
      float* x[1] = {out.data() + at};
      c.process(x, 1, 128);
    }
    const double steady = std::max(peakOf(out, 12000, 24000), peakOf(out, 40000, 48000));
    near("a jump in frequency stays within the level either side", peakOf(out, 24064, 30000) / steady, 1, 0.25);
  }

  // A gain swept over its range in 50 ms makes no click: compared with a slow sweep, no
  // more arrives above 8 kHz from a 500 Hz tone.
  {
    auto roughness = [](int frames) {
      Contour c;
      const std::vector<float> in = sine(500, 0.25, frames + 4800);
      std::vector<float> out = in;
      for (size_t at = 0; at < out.size(); at += 128) {
        Settings s;
        const float u = std::min(1.f, float(at) / float(frames));
        s.band(0, {1, 0, 500, -24 + 48 * u, 1, 12, -24, 0, 10, 120, 0});
        c.set(s.p);
        float* x[1] = {out.data() + at};
        c.process(x, 1, int(std::min<size_t>(128, out.size() - at)));
      }
      // Third differences leave a 500 Hz tone almost nothing and keep steps and corners.
      double worst = 0;
      for (size_t i = 3; i < out.size(); ++i) {
        const double d = out[i] - 3.0 * out[i - 1] + 3.0 * out[i - 2] - out[i - 3];
        const double level = std::max(0.02, peakOf(out, std::max(0, int(i) - 96), int(i) + 1));
        worst = std::max(worst, std::fabs(d) / level);
      }
      return worst;
    };
    const double slow = roughness(96000), fast = roughness(2400);
    std::printf("      third difference: %.5f slow, %.5f fast\n", slow, fast);
    expect(fast < 2 * slow, "a fast sweep of gain is as smooth as a slow one");
  }

  // A moving band: how far it goes and how long it takes.
  {
    // 4 kHz, so that a few cycles of the tone are short against the times measured.
    auto gainAfter = [](float attack, float release, float range, std::vector<double>& attacking,
                        std::vector<double>& releasing) {
      Settings s;
      s.band(0, {1, 0, 4000, 0, 1, 12, -30, range, attack, release, 0});
      Contour c;
      c.set(s.p);
      std::vector<float> in = sine(4000, 0.316, 96000);   // -10 dBFS, well over the threshold
      for (int i = 48000; i < 96000; ++i) in[size_t(i)] *= 0.0316f;   // then far under it
      const std::vector<float> out = run(c, in);
      for (int i = 0; i + 12 <= 96000; i += 12) {
        const double g = 20 * std::log10(std::max(1e-9, peakOf(out, i, i + 12) / std::max(1e-9, peakOf(in, i, i + 12))));
        (i < 48000 ? attacking : releasing).push_back(g);
      }
    };
    for (float ms : {5.f, 20.f, 100.f}) {
      std::vector<double> down, up;
      gainAfter(ms, 100, -12, down, up);
      near("a loud note takes it the whole range down", down.back(), -12, 0.1);
      size_t i = 0;
      while (i < down.size() && down[i] > -12 * 0.632) ++i;
      char name[64];
      std::snprintf(name, sizeof name, "attack of %g ms reaches 63%% in time", ms);
      near(name, i * 0.25, ms, 0.15 * ms + 0.5);
    }
    for (float ms : {100.f, 500.f}) {
      std::vector<double> down, up;
      gainAfter(5, ms, -12, down, up);
      // The first millisecond still rings with the loud note.
      size_t i = 4;
      while (i < up.size() && up[i] < -12 * 0.368) ++i;
      char name[64];
      std::snprintf(name, sizeof name, "release of %g ms lets go 63%% in time", ms);
      near(name, i * 0.25, ms, 0.15 * ms);
    }
    std::vector<double> down, up;
    gainAfter(5, 100, 9, down, up);
    near("a positive range lifts instead", down.back(), 9, 0.1);
  }

  // Block sizes give the same bytes.
  {
    Settings s;
    s.band(0, {1, 0, 800, 6, 2, 12, -30, -9, 3, 60, 0}).band(1, {1, 3, 60, 0, 0.71f, 24, -24, 0, 10, 120, 0});
    Noise noise;
    std::vector<float> in(9600);
    for (float& v : in) v = 0.3f * noise.next();
    Contour a, b;
    a.set(s.p);
    b.set(s.p);
    expect(run(a, in, 128) == run(b, in, 64), "blocks of 64 and 128 give the same samples");
    // Priming runs one short block of any length before the rest.
    Contour d;
    d.set(s.p);
    std::vector<float> primed = in;
    for (size_t at = 0; at < primed.size();) {
      const size_t n = at == 0 ? 37 : std::min<size_t>(128, primed.size() - at);
      float* x[1] = {primed.data() + at};
      d.process(x, 1, int(n));
      at += n;
    }
    Contour e;
    e.set(s.p);
    expect(primed == run(e, in), "and so does a short block of any length first");
  }

  // A moving band that rests flat still moves after a quiet start.
  {
    Settings s;
    s.band(0, {1, 0, 4000, 0, 1, 12, -30, -12, 5, 100, 0});
    Contour c;
    c.set(s.p);
    std::vector<float> in = sine(4000, 0.316, 96000);
    for (int i = 0; i < 48000; ++i) in[size_t(i)] = 0;
    const std::vector<float> out = run(c, in);
    near("after silence a moving band still answers", 20 * std::log10(peakOf(out, 90000, 96000) / 0.316), -12, 0.1);
  }

  // Which channels a band works on.
  {
    auto stereo = [](float channels, float l, float r, float& outL, float& outR) {
      Settings s;
      s.band(0, {1, 0, 1000, 12, 1, 12, -24, 0, 10, 120, channels});
      Contour c;
      c.set(s.p);
      std::vector<float> a = sine(1000, l, 48000), b = sine(1000, r, 48000);
      for (size_t at = 0; at < a.size(); at += 128) {
        float* x[2] = {a.data() + at, b.data() + at};
        c.process(x, 2, 128);
      }
      outL = float(peakOf(a, 24000, 48000));
      outR = float(peakOf(b, 24000, 48000));
    };
    float l, r;
    const double up = std::pow(10, 12 / 20.0);
    stereo(1, 0.1f, 0.1f, l, r);
    expect(std::fabs(l - 0.1 * up) < 0.002 && std::fabs(r - 0.1) < 1e-4, "left leaves the right alone");
    stereo(3, 0.1f, 0.1f, l, r);
    expect(std::fabs(l - 0.1 * up) < 0.002 && std::fabs(r - 0.1 * up) < 0.002, "middle lifts what both share");
    stereo(4, 0.1f, 0.1f, l, r);
    expect(std::fabs(l - 0.1) < 1e-4, "sides leave it alone");
    stereo(4, 0.1f, -0.1f, l, r);
    expect(std::fabs(l - 0.1 * up) < 0.002 && std::fabs(r - 0.1 * up) < 0.002, "and lift what differs");

    Settings sides;
    sides.band(0, {1, 0, 1000, 12, 1, 12, -24, 0, 10, 120, 4});
    near("a mono sound has no sides", heard(sides, 1000), 0, 1e-6);
  }

  // Silence after sound dies away to nothing, without denormals left running.
  {
    Settings s;
    s.band(0, {1, 0, 50, 24, 40, 12, -60, -24, 0.1f, 2000, 0}).band(1, {1, 3, 20, 0, 40, 48, -24, 0, 10, 120, 0});
    Contour c;
    c.set(s.p);
    std::vector<float> in(48000 * 40, 0.f);
    for (int i = 0; i < 4800; ++i) in[size_t(i)] = i % 100 < 50 ? 0.5f : -0.5f;
    const std::vector<float> out = run(c, in);
    expect(peakOf(out, 48000 * 39, 48000 * 40) == 0, "the tail ends in true silence");
  }

  return result();
}
