#include <cstdio>
#include <vector>
#include "../offline/stretch.h"

namespace {
constexpr double kPi = 3.141592653589793;
int failures = 0;
void check(bool ok, const char* what, double value) {
  std::printf("%s %s (%.4f)\n", ok ? "ok  " : "FAIL", what, value);
  failures += !ok;
}

std::vector<float> run(const std::vector<float>& in, int channels, const offline::Shape& shape) {
  const int frames = int(in.size()) / channels;
  std::vector<float> out(size_t(offline::outFrames(frames, shape.stretch)) * channels);
  offline::render(in.data(), frames, channels, shape, out.data());
  return out;
}

// The strength of one frequency over the middle of the sound.
double strength(const std::vector<float>& x, double hz, size_t from, size_t n) {
  double re = 0, im = 0, w = 0;
  for (size_t i = 0; i < n; ++i) {
    const double h = 0.5 - 0.5 * std::cos(2 * kPi * i / n);
    re += h * x[from + i] * std::cos(2 * kPi * hz * i / 48000);
    im += h * x[from + i] * std::sin(2 * kPi * hz * i / 48000);
    w += h;
  }
  return 2 * std::sqrt(re * re + im * im) / w;
}

// The strongest frequency near the one expected.
double peak(const std::vector<float>& x, double near) {
  double best = 0, at = near;
  for (double hz = near * 0.94; hz <= near * 1.06; hz += near * 0.0005) {
    const double s = strength(x, hz, x.size() / 4, x.size() / 2);
    if (s > best) { best = s; at = hz; }
  }
  return at;
}

double rms(const std::vector<float>& x, size_t from, size_t to) {
  double s = 0;
  for (size_t i = from; i < to; ++i) s += double(x[i]) * x[i];
  return std::sqrt(s / double(to - from));
}
double dB(double v) { return 20 * std::log10(v + 1e-12); }

std::vector<float> tone(double hz, int frames) {
  std::vector<float> x(static_cast<size_t>(frames));
  for (int i = 0; i < frames; ++i) x[size_t(i)] = float(0.3 * std::sin(2 * kPi * hz * i / 48000));
  return x;
}

// A voice: harmonics of one pitch, shaped by two resonances.
std::vector<float> sung(double f0, int frames) {
  std::vector<float> x(static_cast<size_t>(frames), 0.f);
  for (int k = 1; k * f0 < 5000; ++k) {
    const double hz = k * f0;
    const double a = 1 / (1 + std::pow((hz - 700) / 120, 2)) + 0.5 / (1 + std::pow((hz - 1900) / 150, 2)) + 0.02;
    for (int i = 0; i < frames; ++i) x[size_t(i)] += float(0.12 * a * std::sin(2 * kPi * hz * i / 48000 + k));
  }
  return x;
}

// The frequency of the loudest harmonic, which shows where the first resonance stands.
double loudest(const std::vector<float>& x, double f0) {
  double best = 0, at = 0;
  for (int k = 1; k * f0 < 1500; ++k) {
    const double s = strength(x, k * f0, x.size() / 4, x.size() / 2);
    if (s > best) { best = s; at = k * f0; }
  }
  return at;
}
}  // namespace

int main() {
  const std::vector<float> sine = tone(440, 96000);
  for (const bool voice : {false, true}) {
    std::printf("-- %s\n", voice ? "voice" : "vocoder");
    offline::Shape shape;
    shape.voice = voice;
    check(run(sine, 1, shape) == sine, "left alone, the samples come back", 0);
    for (const double stretch : {0.5, 0.8, 1.5, 2.0}) {
      shape.stretch = stretch;
      const auto y = run(sine, 1, shape);
      check(y.size() == size_t(std::llround(96000 * stretch)), "length", double(y.size()));
      const double hz = peak(y, 440);
      check(std::abs(1200 * std::log2(hz / 440)) < 5, "stretched, the pitch stays (Hz)", hz);
      const double level = dB(rms(y, y.size() / 4, 3 * y.size() / 4) / rms(sine, 24000, 72000));
      check(std::abs(level) < 1, "and the level (dB)", level);
    }
    shape.stretch = 1;
    for (const double pitch : {-12.0, -5.0, 3.0, 7.0, 12.0}) {
      shape.pitch = pitch;
      const auto y = run(sung(220, 96000), 1, shape);
      const double want = 220 * std::pow(2, pitch / 12);
      // The harmonic nearest the first resonance, found again where the new pitch puts it.
      const double k = std::max(1.0, std::round(700 / want));
      const double hz = peak(y, k * want) / k;
      check(std::abs(1200 * std::log2(hz / want)) < 8, "pitched (Hz)", hz);
      const double formant = loudest(y, hz);
      // An octave up, the vocoder has too few harmonics to tell the vowel's shape from.
      if (voice || pitch < 12) check(std::abs(formant - 700) <= 0.55 * want, "the vowel stays where it was (Hz)", formant);
    }
    shape.pitch = 0;
    for (const double throat : {-7.0, 7.0}) {
      shape.throat = throat;
      const auto y = run(sung(110, 96000), 1, shape);
      const double want = 700 * std::pow(2, throat / 12), formant = loudest(y, 110);
      check(std::abs(formant - want) <= 140, "throat moves the vowel (Hz)", formant);
      const double hz = peak(y, 110 * std::round(want / 110)) / std::round(want / 110);
      check(std::abs(1200 * std::log2(hz / 110)) < 8, "and not the pitch (Hz)", hz);
    }
  }

  // Hits stay short when stretched: how much of a click's energy is within 10 ms of where it lands.
  {
    std::vector<float> clicks(96000, 0.f);
    unsigned seed = 1;
    for (int at = 12000; at < 96000; at += 24000)
      for (int i = 0; i < 480; ++i) {
        seed = seed * 1664525u + 1013904223u;
        clicks[size_t(at + i)] = float((seed / 4294967296.0 - 0.5) * std::exp(-i / 96.0));
      }
    offline::Shape shape;
    shape.stretch = 1.5;
    const auto y = run(clicks, 1, shape);
    double near = 0, all = 0;
    for (size_t i = 0; i < y.size(); ++i) {
      const double e = double(y[i]) * y[i];
      all += e;
      const long since = (long(i) - 18000 + 480) % 36000;
      if (long(i) >= 17520 && since < 1440) near += e;
    }
    check(near / all > 0.8, "a hit stays together (share of energy near it)", near / all);
  }

  // Two channels stay in step: the same sound on both stays the same on both.
  {
    std::vector<float> both;
    for (const float v : sung(196, 24000)) { both.push_back(v); both.push_back(v); }
    offline::Shape shape;
    shape.stretch = 1.3;
    shape.pitch = 4;
    for (const bool voice : {false, true}) {
      shape.voice = voice;
      const auto y = run(both, 2, shape);
      double apart = 0;
      for (size_t i = 0; i + 1 < y.size(); i += 2) apart = std::max(apart, double(std::abs(y[i] - y[i + 1])));
      check(apart == 0, "alike in, alike out", apart);
    }
  }
  {
    offline::Shape shape;
    shape.reverse = true;
    const auto y = run(sine, 1, shape);
    check(y.front() == sine.back() && y.back() == sine.front(), "backwards", 0);
  }

  std::printf("%s\n", failures ? "FAILED" : "all passed");
  return failures ? 1 : 0;
}
