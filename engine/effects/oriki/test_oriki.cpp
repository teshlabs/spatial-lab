// Oriki on voices made here: a pulse at a known pitch through two resonances, as a vowel is.
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <memory>
#include <vector>
#include "../../tests/check.h"
#include "oriki.h"

static double hz(double note) { return 440 * std::pow(2.0, (note - 69) / 12); }

struct Voice {
  double first = 700, second = 1200, vibrato = 0, noise = 0;
};

static std::vector<float> sing(double f0, int n, const Voice& v = {}) {
  std::vector<float> out(size_t(n), 0.f);
  // Harmonics up to 8 kHz, shaped by two resonances: free of aliasing at any pitch.
  double phase = 0;
  uint32_t seed = 1;
  std::vector<double> gain;
  for (int k = 1; k * f0 < 8000; ++k) {
    const double f = k * f0;
    const auto peak = [f](double at, double width) { return 1 / std::sqrt(1 + std::pow((f - at) / width, 2)); };
    gain.push_back((peak(v.first, 90) + 0.6 * peak(v.second, 120) + 0.05) / std::sqrt(double(k)));
  }
  double top = 0;
  for (int i = 0; i < n; ++i) {
    const double t = i / 48000.0;
    phase += 2 * 3.141592653589793 * f0 * std::pow(2.0, v.vibrato * std::sin(2 * 3.141592653589793 * 5.5 * t) / 12) / 48000;
    double y = 0;
    for (size_t k = 0; k < gain.size(); ++k) y += gain[k] * std::sin(double(k + 1) * phase);
    seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5;
    y += v.noise * (double(seed) / 2147483648.0 - 1);
    out[size_t(i)] = float(y);
    top = std::max(top, std::fabs(y));
  }
  for (float& s : out) s = float(s / top * 0.5);
  return out;
}

struct Set {
  float speed = 0, human = 0, vibrato = 0, throat = 0, breath = 1, blend = 1;
  int key = 0xfff;
};

static std::vector<float> run(const Set& s, std::vector<float> x, int block = 128, bool on = true) {
  auto o = std::make_unique<oriki::Oriki>();
  float p[oriki::kParams] = {s.speed, s.human, s.vibrato, s.throat, s.breath, s.blend};
  p[oriki::kKey] = float(s.key);
  o->set(p);
  for (size_t at = 0; at < x.size(); at += size_t(block)) {
    float* one = x.data() + at;
    o->process(&one, 1, int(std::min(size_t(block), x.size() - at)), on);
  }
  return std::vector<float>(x.begin() + oriki::kLatency, x.end());
}

// The pitch over a stretch, from how far the signal repeats, over many periods: independent of
// the plugin's detector.
static double measured(const std::vector<float>& x, size_t from, size_t n, double near) {
  const double period = 48000 / near;
  const int many = std::max(1, int(1000 / period));
  const int lag = int(many * period);
  double best = -1e30, at = lag;
  std::vector<double> score;
  const int reach = int(std::min(0.45 * period, lag * 0.035)) + 1;   // less than a period either way
  for (int d = -reach; d <= reach; ++d) {
    double same = 0, a = 0, b = 0;
    for (size_t i = from; i < from + n; ++i) {
      same += double(x[i]) * x[i + size_t(lag + d)];
      a += double(x[i]) * x[i];
      b += double(x[i + size_t(lag + d)]) * x[i + size_t(lag + d)];
    }
    score.push_back(same / std::sqrt(a * b + 1e-30));
  }
  for (size_t k = 1; k + 1 < score.size(); ++k)
    if (score[k] > best) { best = score[k]; at = double(k); }
  const size_t k = size_t(at);
  const double a = score[k - 1], b = score[k], c = score[k + 1];
  const double shift = 0.5 * (a - c) / (a - 2 * b + c);
  return 48000 * many / (lag - reach + double(k) + shift);
}

static double cents(double f, double want) { return 1200 * std::log2(f / want); }

int main() {
  // Detection on its own, 80 to 800 Hz: within 5 cents and never an octave out.
  {
    double worst = 0;
    int octaves = 0, lost = 0, tried = 0;
    const Voice voices[] = {{700, 1200, 0, 0}, {300, 2300, 0, 0.01}, {500, 900, 0, 0.05}, {240, 800, 0, 0}};
    for (const Voice& v : voices)
      for (double f0 = 80; f0 <= 800; f0 *= 1.0931) {
        const auto x = sing(f0, 12000, v);
        const oriki::Found found = oriki::estimate(x.data() + 3000);
        ++tried;
        if (found.period <= 0) { ++lost; continue; }
        const double got = 48000 / found.period, off = std::fabs(cents(got, f0));
        if (off > 600) ++octaves;
        else worst = std::max(worst, off);
      }
    std::printf("      %d voices: %d lost, %d an octave out\n", tried, lost, octaves);
    expect(lost == 0 && octaves == 0, "every one found, none an octave out");
    near("furthest from the true pitch, cents", worst, 0, 5);
  }
  // Corrected to the note: sung 35 cents sharp or flat, heard within 5 cents of it.
  {
    double worst = 0;
    for (double note = 40; note <= 79; note += 3.0)
      for (double off : {0.35, -0.3}) {
        const double f0 = hz(note + off);
        if (f0 < 80 || f0 > 800) continue;
        const auto y = run(Set(), sing(f0, 40000));
        const double got = measured(y, 16000, 8000, hz(note));
        worst = std::max(worst, std::fabs(cents(got, hz(note))));
      }
    near("corrected notes, furthest from the note, cents", worst, 0, 5);
  }
  {
    // Unvoiced sound at Breath 100% comes out as it went in.
    std::vector<float> noise(48000);
    uint32_t seed = 7;
    for (float& s : noise) { seed ^= seed << 13; seed ^= seed >> 17; seed ^= seed << 5; s = 0.2f * (float(seed) / 2147483648.f - 1); }
    const auto y = run(Set(), noise);
    double apart = 0;
    for (size_t i = 0; i < y.size(); ++i) apart = std::max(apart, double(std::fabs(y[i] - noise[i])));
    near("noise at Breath 100%: furthest from what went in", apart, 0, 0);
    Set s;
    s.breath = 0;
    const auto soft = run(s, noise);
    double a = 0, b = 0;
    for (size_t i = 4800; i < soft.size(); ++i) { a += double(soft[i]) * soft[i]; b += double(noise[i]) * noise[i]; }
    near("at Breath 0, dB down", 10 * std::log10(a / b), -24, 0.2);
  }
  {
    // With no note to go to and the vibrato left alone, a voice comes out as it went in.
    Set s;
    s.key = 0;
    s.vibrato = 1;
    const auto x = sing(220, 48000, {700, 1200, 0.3, 0});
    const auto y = run(s, x);
    double apart = 0;
    for (size_t i = 0; i < y.size(); ++i) apart = std::max(apart, double(std::fabs(y[i] - x[i])));
    near("at rest: furthest from what went in", apart, 0, 1e-6);
  }
  {
    // A steady corrected note keeps its level and has no steps larger than its own.
    const auto x = sing(hz(57.3), 60000);
    const auto y = run(Set(), x);
    double a = 0, b = 0, own = 0, most = 0;
    for (size_t i = 16000; i < 48000; ++i) {
      a += double(y[i]) * y[i];
      b += double(x[i]) * x[i];
      own = std::max(own, double(std::fabs(x[i] - x[i - 1])));
      most = std::max(most, double(std::fabs(y[i] - y[i - 1])));
    }
    near("level of a corrected note, dB", 10 * std::log10(a / b), 0, 1);
    std::printf("      largest step %.4f, the voice's own %.4f\n", most, own);
    expect(most < 1.25 * own, "no clicks");
  }
  {
    // Vibrato 0 flattens it; 200% doubles it.
    for (float amount : {0.f, 1.f, 2.f}) {
      Set s;
      s.vibrato = amount;
      const auto y = run(s, sing(hz(57), 72000, {700, 1200, 0.5, 0}));
      double low = 1e9, high = -1e9;
      for (size_t at = 24000; at + 4000 < 60000; at += 700) {
        const oriki::Found f = oriki::estimate(y.data() + at);
        const double note = oriki::noteOf(f.period);
        low = std::min(low, note);
        high = std::max(high, note);
      }
      std::printf("      vibrato %3.0f%%: %.2f semitones peak to peak (sung 1.0)\n", 100 * amount, high - low);
      expect(amount == 0 ? high - low < 0.25 : amount == 1 ? std::fabs(high - low - 0.9) < 0.25 : high - low > 1.4, "vibrato follows the knob");
    }
  }
  {
    // Throat moves the resonances, not the pitch.
    for (float throat : {-7.f, 7.f}) {
      Set s;
      s.throat = throat;
      const auto y = run(s, sing(120, 60000, {700, 700, 0, 0}));
      const double f = 48000 / oriki::estimate(y.data() + 20000).period;
      // The strongest harmonic of what comes out, where the voice's was at its resonance, 700 Hz.
      double best = 0, at = 0;
      for (int k = 2; k <= 15; ++k) {
        double re = 0, im = 0;
        for (size_t i = 16000; i < 40000; ++i) {
          re += y[i] * std::cos(2 * 3.141592653589793 * k * f * double(i) / 48000);
          im += y[i] * std::sin(2 * 3.141592653589793 * k * f * double(i) / 48000);
        }
        if (re * re + im * im > best) { best = re * re + im * im; at = k * f; }
      }
      std::printf("      throat %+.0f: pitch %.1f Hz, strongest harmonic %.0f Hz (was 700)\n", throat, f, at);
      // 120 Hz is 46.5 semitones up, so the note it is corrected to is one of the two beside it.
      expect(std::min(std::fabs(cents(f, hz(46))), std::fabs(cents(f, hz(47)))) < 5, "pitch stays");
      expect(throat < 0 ? at < 600 : at > 850, "resonance moves");
    }
  }
  {
    // The curve drawn over a whole phrase is what playing it does.
    const auto x = sing(hz(52.4), 48000, {700, 1200, 0.3, 0.01});
    float p[oriki::kParams] = {40, 0.5f, 1, 0, 1, 1};
    p[oriki::kKey] = 0xfff;
    std::vector<float> drawn(size_t(2 * oriki::hops(48000)));
    oriki::curve(x.data(), 48000, p, drawn.data());
    auto o = std::make_unique<oriki::Oriki>();
    o->set(p);
    auto y = x;
    double apart = 0;
    for (int at = 0; at + 128 <= 48000; at += 128) {
      float* one = y.data() + at;
      o->process(&one, 1, 128, true);
      if (at + 128 < oriki::kSpan / 2) continue;
      // The last hop found by the end of this block.
      const int hop = (at + 128 - oriki::kSpan / 2) / oriki::kHop;
      apart = std::max(apart, double(std::fabs(o->sung() - drawn[size_t(2 * hop)])));
      apart = std::max(apart, double(std::fabs(o->heard() - drawn[size_t(2 * hop + 1)])));
    }
    near("drawn and played, semitones apart", apart, 0, 0);
  }
  {
    const auto x = sing(196.5, 96000, {700, 1200, 0.3, 0.02});
    const auto a = run(Set(), x), b = run(Set(), x, 61);
    double apart = 0;
    for (size_t i = 0; i < a.size(); ++i) apart = std::max(apart, double(std::fabs(a[i] - b[i])));
    near("the same in blocks of 61 as of 128", apart, 0, 0);
    // A unit that takes a later turn at finding the pitch is heard the same.
    auto late = std::make_unique<oriki::Oriki>();
    late->takeTurn(7);
    float p[oriki::kParams] = {0, 0, 0, 0, 1, 1};
    p[oriki::kKey] = 0xfff;
    late->set(p);
    auto c = x;
    for (size_t at = 0; at + 128 <= c.size(); at += 128) {
      float* one = c.data() + at;
      late->process(&one, 1, 128, true);
    }
    apart = 0;
    for (size_t i = 0; i < a.size(); ++i) apart = std::max(apart, double(std::fabs(a[i] - c[i + oriki::kLatency])));
    near("the same in the last turn", apart, 0, 0);
    const auto t0 = std::chrono::steady_clock::now();
    for (int k = 0; k < 8; ++k) run(Set(), x);
    const double s = std::chrono::duration<double>(std::chrono::steady_clock::now() - t0).count();
    std::printf("      one voice costs %.2f%% of real time here\n", 100 * s / 16);
  }
  return result();
}
