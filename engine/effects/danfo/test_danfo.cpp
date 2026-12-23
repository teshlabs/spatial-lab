#include <vector>
#include "../../tests/check.h"
#include "danfo.h"

using namespace danfo;

namespace {

constexpr double kTwoPi = 6.283185307179586;
const Oversampled::Filters filters;

struct Settings {
  float p[kParams] = {0, 0, 200, 250, 0, 1, 0, 0};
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

std::vector<float> run(Danfo& d, std::vector<float> x, float* trace = nullptr, int block = 128) {
  for (size_t at = 0; at < x.size(); at += size_t(block)) {
    float* lane[1] = {x.data() + at};
    const int n = int(std::min(x.size() - at, size_t(block)));
    d.process(lane, 1, n, filters, trace ? trace + at : nullptr);
  }
  return x;
}

std::vector<float> run(const Settings& s, const std::vector<float>& x) {
  Danfo d;
  d.set(s.p);
  return run(d, x);
}

double db(double v) { return 20 * std::log10(std::max(v, 1e-12)); }

double peakOf(const std::vector<float>& x, int from, int to) {
  double p = 0;
  for (int i = from; i < to; ++i) p = std::max(p, std::fabs(double(x[size_t(i)])));
  return p;
}

// The level of one frequency over whole cycles.
double at(const std::vector<float>& x, double hz, int from, int to) {
  double a = 0, b = 0;
  for (int i = from; i < to; ++i) {
    a += x[size_t(i)] * std::cos(kTwoPi * hz * i / 48000);
    b += x[size_t(i)] * std::sin(kTwoPi * hz * i / 48000);
  }
  return 2 * std::sqrt(a * a + b * b) / (to - from);
}

// Harmonics 2 to 6 against the fundamental.
double distortion(const std::vector<float>& x, double hz) {
  double sum = 0;
  for (int k = 2; k <= 6; ++k) sum += std::pow(at(x, k * hz, 48000, 96000), 2);
  return std::sqrt(sum) / at(x, hz, 48000, 96000);
}

// From a step until the reduction has gone 63% of the way, in ms.
double after(const std::vector<float>& trace, int step, double from, double to) {
  const double mark = from + (to - from) * (1 - std::exp(-1.0));
  for (size_t i = size_t(step); i < trace.size(); ++i) {
    const double v = trace[i], before = i ? trace[i - 1] : from;
    if ((to > from) == (v >= mark)) {
      const double part = v == before ? 1 : (mark - before) / (v - before);
      return (double(i) - step + part) / 48.0;
    }
  }
  return -1;
}

}  // namespace

int main() {
  // The curve: how much louder comes out for 10 dB more going in, well over the threshold.
  const double ratios[4] = {4, 8, 12, 20};
  for (int r = 0; r < 4; ++r) {
    Settings s;
    s.with(kRatio, float(r)).with(kDrive, 12).with(kAttack, 20).with(kRelease, 1100);
    const double low = db(peakOf(run(s, sine(5000, 0.25, 48000)), 24000, 48000));
    const double high = db(peakOf(run(s, sine(5000, 0.79, 48000)), 24000, 48000));
    char name[64];
    std::snprintf(name, sizeof name, "ratio %g: 10 dB more in gives this much more out", ratios[r]);
    near(name, high - low, 10 / ratios[r], 0.25);
  }
  {
    Settings s;
    s.with(kRatio, kAll).with(kDrive, 12).with(kAttack, 20).with(kRelease, 1100);
    const double a = db(peakOf(run(s, sine(5000, 0.25, 48000)), 24000, 48000));
    const double b = db(peakOf(run(s, sine(5000, 0.79, 48000)), 24000, 48000));
    std::printf("      all buttons: 10 dB more in gives %.2f dB more out\n", b - a);
    expect(b - a < 10.0 / 20, "all buttons is steeper than twenty to one");
    Settings twenty = s;
    twenty.with(kRatio, 3);
    const std::vector<float> hit = sine(2000, 0.5, 9600);
    const std::vector<float> all = run(s, hit), plain = run(twenty, hit);
    expect(peakOf(all, 0, 96) / peakOf(all, 4800, 9600) > 1.3 * peakOf(plain, 0, 96) / peakOf(plain, 4800, 9600),
           "and lets the start of a hit through");
  }
  {
    Settings s;
    const std::vector<float> quiet = run(s, sine(1000, 0.1, 48000)), loud = run(s, sine(1000, 0.9, 48000));
    near("below the threshold nothing is turned down", db(peakOf(quiet, 24000, 48000) / 0.1), 0, 0.001);
    expect(db(peakOf(loud, 24000, 48000) / 0.9) < -5, "above it, it is");
  }

  // Attack and release take the time on the label.
  for (float us : {20.f, 50.f, 200.f, 800.f})
    for (int r : {0, 3}) {
      Settings s;
      s.with(kAttack, us).with(kRatio, float(r));
      Danfo d;
      d.set(s.p);
      std::vector<float> x(9600, 0.f), trace(9600);
      for (int i = 4800; i < 9600; ++i) x[size_t(i)] = 0.5f;
      run(d, x, trace.data());
      const double full = trace.back();
      char name[64];
      std::snprintf(name, sizeof name, "attack of %g us at ratio %g, ms", us, ratios[r]);
      near(name, after(trace, 4800, 0, full), us / 1000, 0.15 * us / 1000);
    }
  for (float ms : {50.f, 250.f, 1100.f}) {
    Settings s;
    s.with(kRelease, ms);
    Danfo d;
    d.set(s.p);
    std::vector<float> x(48000 * 4, 0.f), trace(x.size());
    for (int i = 0; i < 4800; ++i) x[size_t(i)] = 0.5f;
    run(d, x, trace.data());
    const double full = trace[4799];
    char name[64];
    std::snprintf(name, sizeof name, "release of %g ms, ms", ms);
    near(name, after(trace, 4800, full, 0), ms, 0.15 * ms);
  }

  // Distortion grows with reduction, and in the low end as the release shortens.
  {
    double last = 0;
    bool rising = true;
    for (float drive : {6.f, 12.f, 18.f, 24.f}) {
      Settings s;
      s.with(kDrive, drive).with(kRelease, 1100).with(kAttack, 800);
      const double thd = distortion(run(s, sine(1000, 0.25, 96000)), 1000);
      std::printf("      1 kHz driven %g dB: distortion %.3f%%\n", drive, 100 * thd);
      rising = rising && thd > last;
      last = thd;
    }
    expect(rising, "harmonics rise with reduction");
    last = 0;
    rising = true;
    for (float release : {1100.f, 300.f, 100.f, 50.f}) {
      Settings s;
      s.with(kDrive, 12).with(kRelease, release).with(kAttack, 100);
      const double thd = distortion(run(s, sine(50, 0.25, 96000)), 50);
      std::printf("      50 Hz with a release of %g ms: distortion %.3f%%\n", release, 100 * thd);
      rising = rising && thd > last;
      last = thd;
    }
    expect(rising, "and at 50 Hz as the release shortens");
  }

  // The detector's low cut lets the bass by.
  {
    Settings s;
    s.with(kDrive, 12);
    const double without = db(peakOf(run(s, sine(40, 0.5, 48000)), 24000, 48000));
    s.with(kBassSkip, 200);
    const double skipped = db(peakOf(run(s, sine(40, 0.5, 48000)), 24000, 48000));
    expect(skipped > without + 6, "with the bass skipped a low note is turned down far less");
  }

  // At rest it adds nothing at all.
  {
    Noise noise;
    std::vector<float> x(48000);
    for (float& v : x) v = 0.1f * noise.next();
    expect(run(Settings(), x) == x, "below the threshold with no drive or iron, every bit is as it was");
    Settings off;
    off.with(kDrive, 24).with(kMix, 0).with(kIron, 1);
    expect(run(off, x) == x, "and so it is with the mix at nothing");
  }

  // Sweeping a control over its range in 50 ms makes no step.
  for (Param k : {kDrive, kOutput, kAttack, kRelease, kRatio, kMix, kBassSkip, kIron}) {
    const float low[8] = {0, -36, 20, 50, 0, 0, 20, 0}, high[8] = {36, 0, 800, 1100, 4, 1, 300, 1};
    auto roughness = [&](int frames) {
      Danfo d;
      const std::vector<float> in = sine(500, 0.5, frames + 4800);
      std::vector<float> out = in;
      for (size_t from = 0; from < out.size(); from += 128) {
        Settings s;
        s.with(kDrive, 12).with(kIron, 0.3f).with(k, low[k] + (high[k] - low[k]) * std::min(1.f, float(from) / float(frames)));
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
    s.with(kDrive, 24).with(kRatio, kAll).with(kIron, 1).with(kBassSkip, 90);
    Noise noise;
    std::vector<float> x(9600);
    for (float& v : x) v = 0.5f * noise.next();
    Danfo a, b;
    a.set(s.p);
    b.set(s.p);
    expect(run(a, x, nullptr, 128) == run(b, x, nullptr, 37), "blocks of 37 and 128 give the same samples");

    std::vector<float> tail(48000 * 10, 0.f);
    std::copy(x.begin(), x.end(), tail.begin());
    const std::vector<float> out = run(s, tail);
    expect(peakOf(out, 48000 * 9, 48000 * 10) == 0, "the tail ends in true silence");
    bool finite = true;
    for (float v : out) finite = finite && std::isfinite(v) && std::fabs(v) < 8;
    expect(finite, "and stays within bounds");
  }

  return result();
}
