#include <vector>
#include "../../tests/check.h"
#include "lagoon.h"

using namespace lagoon;

namespace {

constexpr double kTwoPi = 6.283185307179586;
const Oversampled::Filters filters;

struct Settings {
  float p[kParams] = {65, 0, 0, 0, 1, 0};
  Settings& with(Param k, float v) {
    p[k] = v;
    return *this;
  }
};

std::vector<float> sine(double hz, double peak, int frames) {
  std::vector<float> x(static_cast<size_t>(frames));
  for (int i = 0; i < frames; ++i) x[size_t(i)] = float(peak * std::sin(kTwoPi * hz * i / 48000));
  return x;
}

std::vector<float> run(Lagoon& d, std::vector<float> x, int block = 128) {
  for (size_t at = 0; at < x.size(); at += size_t(block)) {
    float* lane[1] = {x.data() + at};
    d.process(lane, 1, int(std::min(x.size() - at, size_t(block))), filters);
  }
  return x;
}

std::vector<float> run(const Settings& s, const std::vector<float>& x) {
  Lagoon d;
  d.set(s.p);
  return run(d, x);
}

double db(double v) { return 20 * std::log10(std::max(v, 1e-12)); }

double peakOf(const std::vector<float>& x, int from, int to) {
  double p = 0;
  for (int i = from; i < to; ++i) p = std::max(p, std::fabs(double(x[size_t(i)])));
  return p;
}

// The reduction every 16 samples while a tone plays for `on` seconds and then all but stops.
std::vector<double> trace(const Settings& s, double on, double off) {
  Lagoon d;
  d.set(s.p);
  std::vector<double> out;
  long at = 0;
  const long quietAt = long(on * 48000), end = long((on + off) * 48000);
  while (at < end) {
    float block[16];
    for (float& v : block) {
      v = at < quietAt ? float(0.4 * std::sin(kTwoPi * 2000 * double(at) / 48000)) : 0.f;
      ++at;
    }
    float* lane[1] = {block};
    d.process(lane, 1, 16, filters);
    d.takeReduction();
    out.push_back(d.takeReduction());
  }
  return out;
}

// Seconds from `from` until the reduction is at or past `mark`.
double until(const std::vector<double>& t, double from, double mark, bool rising) {
  for (size_t i = size_t(from * 3000); i < t.size(); ++i)
    if (rising ? t[i] >= mark : t[i] <= mark) return double(i) / 3000 - from;
  return -1;
}

}  // namespace

int main() {
  // The curve, well over the threshold.
  for (int mode : {0, 1}) {
    Settings s;
    s.with(kMode, float(mode));
    const double low = db(peakOf(run(s, sine(2000, 0.25, 96000)), 90000, 96000));
    const double high = db(peakOf(run(s, sine(2000, 0.79, 96000)), 90000, 96000));
    const double ratio = cellAt(65, mode == 1).ratio;
    near(mode ? "limit: 10 dB more in gives this much more out" : "level: 10 dB more in gives this much more out",
         high - low, 10 / ratio, 0.2);
  }
  {
    Settings s;
    const double none = db(peakOf(run(s, sine(1000, 0.02, 48000)), 24000, 48000) / 0.02);
    near("well under the threshold nothing is turned down", none, 0, 1e-6);
    Settings more = s;
    more.with(kSqueeze, 85);
    expect(peakOf(run(more, sine(1000, 0.25, 48000)), 24000, 48000) < peakOf(run(s, sine(1000, 0.25, 48000)), 24000, 48000),
           "more squeeze turns down more");
  }

  // Attack, the two stages of release, and the memory.
  {
    Settings s;
    const std::vector<double> t = trace(s, 3, 12);
    const double full = t[size_t(3 * 3000) - 1];
    const double attack = 1000 * until(t, 0, 0.63 * full, true);
    const double half = 1000 * until(t, 3, 0.5 * full, false);
    const double rest = until(t, 3, 0.05 * full, false);
    std::printf("      %.1f dB of reduction: attack %.1f ms, half let go in %.0f ms, 95%% in %.2f s\n", full, attack, half, rest);
    near("attack to 63%, ms", attack, 10, 2.5);
    near("half of the release, ms", half, 60, 20);
    expect(rest > 0.5 && rest < 5, "the rest takes between half a second and five");

    const std::vector<double> brief = trace(s, 0.1, 12);
    const double briefRest = until(brief, 0.1, 0.05 * brief[299], false);
    std::printf("      after 0.1 s of signal 95%% is gone in %.2f s\n", briefRest);
    expect(rest > 1.5 * briefRest, "a longer squeeze is let go more slowly");

    Lagoon d;
    d.set(s.p);
    run(d, sine(2000, 0.4, 480));
    const float young = d.releaseSeconds();
    run(d, sine(2000, 0.4, 48000 * 20));
    std::printf("      slow release time constant %.2f s fresh, %.2f s after 20 s\n", double(young), double(d.releaseSeconds()));
    expect(young >= 0.5f && d.releaseSeconds() <= 5.f && d.releaseSeconds() > 1.5f * young,
           "the slow release stretches within its range");
  }

  // Speech hears the highs more.
  {
    Settings s, speech;
    speech.with(kSpeech, 1);
    const auto level = [](const Settings& set, double hz) {
      return db(peakOf(run(set, sine(hz, 0.25, 48000)), 40000, 48000));
    };
    near("speech leaves the lows as they were", level(speech, 100), level(s, 100), 0.1);
    expect(level(speech, 8000) < level(s, 8000) - 3, "and turns highs down more");
  }

  // The valve bends; at rest nothing does.
  {
    Noise noise;
    std::vector<float> x(48000);
    for (float& v : x) v = 0.05f * noise.next();
    Settings rest;
    rest.with(kSqueeze, 0);
    expect(run(rest, x) == x, "with no squeeze, gain or valve every bit is as it was");
    Settings off;
    off.with(kSqueeze, 90).with(kGain, 20).with(kValve, 1).with(kMix, 0);
    expect(run(off, x) == x, "and so it is with the mix at nothing");
    Settings warm;
    warm.with(kSqueeze, 0).with(kValve, 1);
    const std::vector<float> out = run(warm, sine(1000, 0.5, 96000));
    double a = 0, b = 0;
    for (int i = 48000; i < 96000; ++i) {
      a += out[size_t(i)] * std::cos(kTwoPi * 2000 * i / 48000);
      b += out[size_t(i)] * std::sin(kTwoPi * 2000 * i / 48000);
    }
    const double second = 2 * std::sqrt(a * a + b * b) / 48000 / 0.5;
    std::printf("      valve full, a -6 dB sine: second harmonic %.2f%%\n", 100 * second);
    expect(second > 0.005 && second < 0.1, "the valve adds a second harmonic");
  }

  // Sweeping a control over its range in 50 ms makes no step.
  for (Param k : {kSqueeze, kGain, kMode, kSpeech, kMix, kValve}) {
    const float low[kParams] = {0, 0, 0, 0, 0, 0}, high[kParams] = {100, 40, 1, 1, 1, 1};
    auto roughness = [&](int frames) {
      Lagoon d;
      std::vector<float> out = sine(500, 0.25, frames + 4800);
      for (size_t from = 0; from < out.size(); from += 128) {
        Settings s;
        s.with(kValve, 0.3f).with(k, low[k] + (high[k] - low[k]) * std::min(1.f, float(from) / float(frames)));
        d.set(s.p);
        float* lane[1] = {out.data() + from};
        d.process(lane, 1, int(std::min<size_t>(128, out.size() - from)), filters);
      }
      double worst = 0;
      for (size_t i = 2400; i < out.size(); ++i) {
        const double step = out[i] - 2.0 * out[i - 1] + out[i - 2];
        worst = std::max(worst, std::fabs(step) / std::max(0.02, peakOf(out, int(i) - 96, int(i) + 1)));
      }
      return worst;
    };
    const double slow = roughness(96000), fast = roughness(2400);
    char name[64];
    std::snprintf(name, sizeof name, "a fast sweep of control %d is as smooth as a slow one", int(k));
    if (fast >= 1.5 * slow) std::printf("      %.5f slow, %.5f fast\n", slow, fast);
    expect(fast < 1.5 * slow, name);
  }

  // Block sizes give the same bytes, and silence dies away to nothing.
  {
    Settings s;
    s.with(kSqueeze, 100).with(kGain, 40).with(kMode, 1).with(kSpeech, 1).with(kValve, 1);
    Noise noise;
    std::vector<float> x(9600);
    for (float& v : x) v = 0.5f * noise.next();
    Lagoon a, b;
    a.set(s.p);
    b.set(s.p);
    expect(run(a, x, 128) == run(b, x, 37), "blocks of 37 and 128 give the same samples");

    std::vector<float> tail(48000 * 10, 0.f);
    std::copy(x.begin(), x.end(), tail.begin());
    const std::vector<float> out = run(s, tail);
    expect(peakOf(out, 48000 * 9, 48000 * 10) == 0, "the tail ends in true silence");
    bool finite = true;
    for (float v : out) finite = finite && std::isfinite(v) && std::fabs(v) < 100;
    expect(finite, "and stays within bounds");
  }

  return result();
}
