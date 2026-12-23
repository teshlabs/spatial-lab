#include <algorithm>
#include <complex>
#include <memory>
#include <vector>
#include "../../tests/check.h"
#include "../meters/loudness.h"
#include "harmattan.h"

using namespace harmattan;

namespace {

struct Set {
  float p[kParams] = {kHall, 0, 30, 1, 0.8f, 0, 0, 360, 1, 2, 2, 2, 2, 1, 1, 1, 1, 1, 0, 3, 20000, 0};
  Set& with(int i, float v) {
    p[i] = v;
    return *this;
  }
  Set& decay(float front, float back, float left, float right) {
    const float d[4] = {front, back, left, right};
    std::copy(d, d + 4, p + kFront);
    return *this;
  }
};

struct Field {
  std::vector<float> ch[kField];
};

// Runs the reverb over `in` (zero past its end) for `samples` samples.
Field run(Harmattan& h, const std::vector<float>& in, int samples) {
  Field out;
  static float field[kField][kBlock];
  for (int at = 0; at < samples; at += kBlock) {
    float block[kBlock] = {};
    for (int i = 0; i < kBlock && at + i < int(in.size()); ++i) block[i] = in[size_t(at + i)];
    for (auto& c : field) std::fill(c, c + kBlock, 0.f);
    h.process(block, field);
    for (int c = 0; c < kField; ++c) out.ch[c].insert(out.ch[c].end(), field[c], field[c] + kBlock);
  }
  return out;
}

Field impulse(const Set& set, float seconds) {
  auto h = std::make_unique<Harmattan>();
  h->set(set.p);
  return run(*h, {1.f}, int(seconds * 48000));
}

// What the field holds towards a horizontal direction: a third-order beam, max-rE weighted.
std::vector<float> beam(const Field& f, float azimuth) {
  float y[kField];
  encode3(azimuth, 0, y);
  static constexpr float kWeights[4] = {1, 0.861f, 0.612f, 0.305f};
  std::vector<float> out(f.ch[0].size(), 0.f);
  for (int c = 0; c < kField; ++c) {
    const int order = c < 1 ? 0 : c < 4 ? 1 : c < 9 ? 2 : 3;
    const float w = float(2 * order + 1) * kWeights[order] * y[c];
    for (size_t i = 0; i < out.size(); ++i) out[i] += w * f.ch[c][i];
  }
  return out;
}

// The time to fall 60 dB in a band round `hz`, from the slope between -5 and -25 dB. `q` is
// 1.41 for an octave and 4.3 for a third of one.
double decayTime(const std::vector<std::vector<float>>& responses, double hz, double q) {
  const double w = 2 * 3.14159265358979 * hz / 48000, alpha = std::sin(w) / (2 * q), a0 = 1 + alpha;
  const double b0 = alpha / a0, a1 = -2 * std::cos(w) / a0, a2 = (1 - alpha) / a0;
  std::vector<double> energy(responses[0].size(), 0.0);
  for (const auto& x : responses) {
    std::vector<double> band(x.begin(), x.end());
    for (int pass = 0; pass < 2; ++pass) {
      double z1 = 0, z2 = 0;
      for (double& v : band) {
        const double y = b0 * v + z1;
        z1 = -a1 * y + z2;
        z2 = -b0 * v - a2 * y;
        v = y;
      }
    }
    for (size_t i = 0; i < band.size(); ++i) energy[i] += band[i] * band[i];
  }
  for (size_t i = energy.size() - 1; i > 0; --i) energy[i - 1] += energy[i];
  auto reaches = [&](double db) {
    const double level = energy[0] * std::pow(10.0, db / 10);
    for (size_t i = 0; i < energy.size(); ++i)
      if (energy[i] <= level) return double(i) / 48000;
    return 1e9;
  };
  return 3 * (reaches(-25) - reaches(-5));
}

// The wanted factor at a pitch, on a log scale between the five points.
double curve(const float pitch[5], double hz) {
  if (hz <= kPitches[0]) return pitch[0];
  for (int i = 1; i < 5; ++i)
    if (hz <= kPitches[i])
      return pitch[i - 1] + (pitch[i] - pitch[i - 1]) * std::log(hz / kPitches[i - 1]) / std::log(double(kPitches[i] / kPitches[i - 1]));
  return pitch[4];
}

// The response towards each of the four sides in rooms of five sizes near 30 m, whose decays
// are averaged, as a measured room's are over several places.
std::vector<std::vector<float>> sides(Set set, float seconds) {
  std::vector<std::vector<float>> out[4];
  const float directions[4] = {0, 3.14159265f, 1.5707963f, -1.5707963f};
  for (float size : {26.f, 28.f, 30.f, 33.f, 36.f}) {
    const Field f = impulse(set.with(kSize, size), seconds);
    for (int d = 0; d < 4; ++d) out[d].push_back(beam(f, directions[d]));
  }
  std::vector<std::vector<float>> all;
  for (int d = 0; d < 4; ++d)
    for (auto& r : out[d]) all.push_back(std::move(r));
  return all;
}

std::vector<std::vector<float>> side(const std::vector<std::vector<float>>& all, int d) {
  return {all.begin() + d * 5, all.begin() + d * 5 + 5};
}

void decays() {
  const char* names[4] = {"front", "back", "left", "right"};
  const float cases[3][4] = {{1, 2.5f, 1.6f, 1.6f}, {2.5f, 1, 1.6f, 1.6f}, {2, 2, 2, 2}};
  double worst = 0;
  for (const auto& c : cases)
    for (int type = 0; type < kTypes; ++type) {
      Set set;
      set.with(kType, float(type)).decay(c[0], c[1], c[2], c[3]);
      const auto all = sides(set, 6);
      for (int d = 0; d < 4; ++d) {
        const auto y = side(all, d);
        for (double hz : {500.0, 1000.0, 2000.0, 4000.0}) {
          const double got = decayTime(y, hz, 1.41), error = got / c[d] - 1;
          worst = std::max(worst, std::fabs(error));
          if (std::fabs(error) > 0.1)
            std::printf("  type %d %s %.0f Hz: %.2f s for %.2f s\n", type, names[d], hz, got, c[d]);
        }
      }
    }
  std::printf("  worst decay error %.1f%%\n", 100 * worst);
  expect(worst <= 0.1, "each direction decays within 10% of what is set, front to back up to 2.5");

  const float pitch[5] = {1.4f, 1.2f, 1, 0.7f, 0.5f};
  Set set;
  set.decay(1, 2.5f, 1.6f, 1.6f);
  for (int i = 0; i < 5; ++i) set.with(kPitch1 + i, pitch[i]);
  const auto all = sides(set, 8);
  double off = 0;
  for (int d = 0; d < 2; ++d) {
    const auto y = side(all, d);
    for (double hz : {125.0, 400.0, 1600.0, 5000.0, 8000.0}) {
      const double want = set.p[kFront + d] * curve(pitch, hz), got = decayTime(y, hz, 4.3);
      std::printf("  %s %5.0f Hz: %.2f s for %.2f s\n", names[d], hz, got, want);
      off = std::max(off, std::fabs(got / want - 1));
    }
  }
  expect(off <= 0.12, "decay follows the pitch curve within 12%");
}

void transform(std::vector<std::complex<double>>& a) {
  const size_t n = a.size();
  for (size_t i = 1, j = 0; i < n; ++i) {
    size_t bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) std::swap(a[i], a[j]);
  }
  for (size_t len = 2; len <= n; len <<= 1) {
    const std::complex<double> step = std::polar(1.0, -2 * 3.14159265358979 / double(len));
    for (size_t i = 0; i < n; i += len) {
      std::complex<double> w = 1;
      for (size_t j = 0; j < len / 2; ++j, w *= step) {
        const auto u = a[i + j], v = a[i + j + len / 2] * w;
        a[i + j] = u + v;
        a[i + j + len / 2] = u - v;
      }
    }
  }
}

// How far the strongest tone of the late tail stands above the third of an octave round it:
// the spectrum of 0.5 to 2.5 s with the decay undone, averaged over overlapping windows.
// Ideal decaying noise measures about 4 dB.
double ringing(const Set& set) {
  const std::vector<float> w = impulse(set, 3).ch[0];
  const int n = 16384;
  std::vector<double> power(n / 2, 0);
  for (int start = 24000; start + n <= 120000; start += n / 2) {
    std::vector<std::complex<double>> a(n);
    for (int i = 0; i < n; ++i)
      a[size_t(i)] = w[size_t(start + i)] * std::pow(10.0, 3.0 * (start + i - 24000) / (48000.0 * set.p[kFront])) *
                     (0.5 - 0.5 * std::cos(2 * 3.14159265358979 * i / n));
    transform(a);
    for (int k = 0; k < n / 2; ++k) power[size_t(k)] += std::norm(a[size_t(k)]);
  }
  double worst = -100;
  for (int k = 40; k < n * 10000 / 48000; ++k) {
    const int low = int(k / 1.122), high = int(k * 1.122) + 1;
    double sum = 0;
    for (int m = low; m < high; ++m) sum += power[size_t(m)];
    worst = std::max(worst, 10 * std::log10(power[size_t(k)] / (sum / (high - low))));
  }
  return worst;
}

void tones() {
  double worst = 0;
  for (int type = 0; type < kTypes; ++type)
    for (float size : {8.f, 30.f, 70.f}) {
      Set set;
      set.with(kType, float(type)).with(kSize, size);
      const double db = ringing(set);
      std::printf("  type %d size %2.0f m: strongest tone %.1f dB\n", type, size, db);
      worst = std::max(worst, db);
    }
  expect(worst <= 6, "no tone stands more than 6 dB above its surroundings in the late tail");
}

std::vector<float> noise(float seconds, float level) {
  Noise n;
  std::vector<float> x(size_t(seconds * 48000));
  for (float& v : x) v = level * n.next();
  return x;
}

void loudness() {
  double low = 100, high = -100;
  for (int type = 0; type < kTypes; ++type) {
    Set set;
    set.with(kType, float(type));
    auto h = std::make_unique<Harmattan>();
    h->set(set.p);
    const Field f = run(*h, noise(8, 0.1f), 8 * 48000);
    LoudnessMeter meter;
    meter.push(f.ch[0].data() + 4 * 48000, f.ch[0].data() + 4 * 48000, 4 * 48000);
    std::printf("  type %d: %.2f LUFS\n", type, meter.integrated());
    low = std::min(low, meter.integrated());
    high = std::max(high, meter.integrated());
  }
  expect(high - low <= 1, "the five types are as loud as each other within 1 dB");

  double first = 0;
  bool steady = true;
  for (float seconds : {0.6f, 2.f, 6.f}) {
    Set set;
    set.decay(seconds, seconds, seconds, seconds);
    auto h = std::make_unique<Harmattan>();
    h->set(set.p);
    const Field f = run(*h, noise(16, 0.1f), 16 * 48000);
    LoudnessMeter meter;
    meter.push(f.ch[0].data() + 12 * 48000, f.ch[0].data() + 12 * 48000, 4 * 48000);
    std::printf("  %.1f s: %.2f LUFS\n", seconds, meter.integrated());
    if (seconds == 0.6f) first = meter.integrated();
    steady = steady && std::fabs(meter.integrated() - first) <= 2.5;
  }
  expect(steady, "a longer tail is not much louder");
}

double energy(const std::vector<float>& x, float from, float to) {
  double sum = 0;
  for (size_t i = size_t(from * 48000); i < size_t(to * 48000) && i < x.size(); ++i) sum += double(x[i]) * x[i];
  return sum;
}

void behaviour() {
  {
    // Narrowed to nothing, everything comes from the front.
    Set set;
    const Field wide = impulse(set.with(kWidth, 360), 2);
    const Field narrow = impulse(set.with(kWidth, 0), 2);
    auto side = [](const Field& f) { return energy(f.ch[1], 0, 2) / energy(f.ch[0], 0, 2); };
    expect(side(wide) > 0.1 && side(narrow) < 1e-6, "width 0 leaves nothing to the sides");
  }
  {
    Set set;
    auto plain = std::make_unique<Harmattan>(), ducked = std::make_unique<Harmattan>();
    plain->set(set.p);
    ducked->set(set.with(kDuck, -12).p);
    std::vector<float> in = noise(2, 0.3f);
    const Field a = run(*plain, in, 4 * 48000), b = run(*ducked, in, 4 * 48000);
    const double during = 10 * std::log10(energy(b.ch[0], 1, 2) / energy(a.ch[0], 1, 2));
    const double after = 10 * std::log10(energy(b.ch[0], 3, 4) / energy(a.ch[0], 3, 4));
    near("ducked while the sound plays, dB", during, -12, 0.5);
    near("and back when it stops, dB", after, 0, 0.5);
  }
  {
    Set set;
    auto h = std::make_unique<Harmattan>();
    h->set(set.p);
    run(*h, noise(1, 0.3f), 48000);
    h->set(set.with(kHold, 1).p);
    const Field held = run(*h, noise(20, 0.3f), 20 * 48000);
    const double change = 10 * std::log10(energy(held.ch[0], 18, 19) / energy(held.ch[0], 2, 3));
    std::printf("  held for 16 s: %.2f dB\n", change);
    expect(change < 0.5 && change > -6, "a held tail stays, and takes nothing more in");
  }
  {
    Set set;
    auto h = std::make_unique<Harmattan>();
    h->set(set.decay(0.5f, 0.5f, 0.5f, 0.5f).p);
    run(*h, noise(1, 0.5f), 48000);
    const Field tail = run(*h, {}, 4 * 48000);
    double last = 0;
    for (size_t i = tail.ch[0].size() - 4800; i < tail.ch[0].size(); ++i) last = std::max(last, double(std::fabs(tail.ch[0][i])));
    expect(last == 0, "silence in, silence out once the tail is over");
  }
  {
    Set set;
    const Field a = impulse(set, 1), b = impulse(set, 1);
    expect(a.ch[0] == b.ch[0] && a.ch[7] == b.ch[7], "the same every run");
  }
}

// The largest step from one sample to the next while a tone goes in and a control goes from
// `from` to `to` over `seconds`. Equal ends give what the sound itself makes.
double step(int param, float from, float to, float seconds) {
  Set set;
  set.with(kBlend, 1);
  auto h = std::make_unique<Harmattan>();
  h->set(set.with(param, from).p);
  static float field[kField][kBlock];
  double worst = 0;
  float last = 0, phase = 0;
  const int blocks = int((1 + seconds + 0.5f) * 48000 / kBlock);
  for (int b = 0; b < blocks; ++b) {
    const float t = float(b) * kBlock / 48000;
    const float at = std::min(1.f, std::max(0.f, (t - 1) / seconds));
    h->set(set.with(param, from + (to - from) * at).p);
    float in[kBlock];
    for (float& v : in) v = 0.25f * std::sin(phase += 6.2831853f * 220 / 48000);
    for (auto& c : field) std::fill(c, c + kBlock, 0.f);
    h->process(in, field);
    for (float v : field[0]) {
      if (t > 0.9f) worst = std::max(worst, double(std::fabs(v - last)));
      last = v;
    }
  }
  return worst;
}

void sweeps() {
  std::printf("No clicks when a control is swept in 50 ms:\n");
  const struct {
    const char* name;
    int param;
    float from, to;
  } controls[] = {{"blend", kBlend, 0, 1},       {"early", kEarly, 0, 1},     {"before", kBefore, 0, 250},
                  {"size", kSize, 4, 80},        {"density", kDensity, 0, 1}, {"drift", kDrift, 0, 2},
                  {"duck", kDuck, 0, -24},       {"width", kWidth, 0, 360},   {"front", kFront, 0.2f, 12},
                  {"pitch", kPitch3, 0.2f, 2},   {"height", kHeight, -1, 1},  {"tone", kTone, 1000, 20000}};
  for (const auto& c : controls) {
    const double swept = step(c.param, c.from, c.to, 0.05f);
    const double still = std::max(step(c.param, c.from, c.from, 0.05f), step(c.param, c.to, c.to, 0.05f));
    if (swept > 1.5 * still + 0.01) std::printf("  %s: step %.4f, still %.4f\n", c.name, swept, still);
    expect(swept <= 1.5 * still + 0.01, c.name);
  }
}

// A response of seeded noise dying away, a different one in each channel.
std::vector<std::vector<float>> response(int channels, int frames) {
  std::vector<std::vector<float>> h(channels, std::vector<float>(size_t(frames)));
  unsigned seed = 1;
  for (auto& c : h) {
    double energy = 0;
    for (int i = 0; i < frames; ++i) {
      seed = seed * 1664525u + 1013904223u;
      c[size_t(i)] = (float(seed >> 8) / 8388608.f - 1) * std::exp(-4.f * float(i) / float(frames));
      energy += double(c[size_t(i)]) * c[size_t(i)];
    }
    for (float& v : c) v = float(v / std::sqrt(energy));
  }
  return h;
}

void load(LoadedRoom& room, const std::vector<std::vector<float>>& h) {
  const int parts = room.begin(int(h[0].size()), int(h.size()));
  for (int part = 0; part < parts; ++part) {
    float* to = room.staging();
    for (size_t c = 0; c < h.size(); ++c)
      for (int i = 0; i < LoadedRoom::partLength(part) && room.partStart(part) + i < int(h[c].size()); ++i)
        to[c * LoadedRoom::kChunk + size_t(i)] = h[c][size_t(room.partStart(part) + i)];
    room.take(part);
  }
}

// The largest difference between what the room gives and the convolution worked out directly,
// against the largest the direct one reaches.
double against(LoadedRoom& room, const std::vector<std::vector<float>>& h, int samples) {
  std::vector<float> in(size_t(samples), 0.f);
  unsigned seed = 7;
  for (int i = 0; i < samples; i += 97) {
    seed = seed * 1664525u + 1013904223u;
    in[size_t(i)] = float(seed >> 8) / 8388608.f - 1;
  }
  double worst = 0, peak = 0;
  float out[LoadedRoom::kChannels][kBlock];
  for (int at = 0; at + kBlock <= samples; at += kBlock) {
    room.process(&in[size_t(at)], out);
    for (size_t c = 0; c < h.size(); ++c)
      for (int i = 0; i < kBlock; ++i) {
        double direct = 0;
        for (int n = at + i; n >= 0; n -= 1)
          if (in[size_t(n)] != 0 && at + i - n < int(h[c].size())) direct += double(in[size_t(n)]) * h[c][size_t(at + i - n)];
        worst = std::max(worst, std::fabs(direct - out[c][i]));
        peak = std::max(peak, std::fabs(direct));
      }
  }
  return worst / peak;
}

void rooms() {
  std::printf("A loaded room:\n");
  auto room = std::make_unique<LoadedRoom>();
  for (const int frames : {100, 2048, 2049, 5000, 20000})
    for (const int channels : {1, 2, 4}) {
      const auto h = response(channels, frames);
      load(*room, h);
      const double error = against(*room, h, frames + 6000);
      if (error > 1e-5) std::printf("  %d frames, %d channels: %.2e\n", frames, channels, error);
      expect(error <= 1e-5, "is the convolution of the two");
    }

  // After a reset, nothing heard before comes back.
  const auto h = response(2, 30000);
  load(*room, h);
  float block[kBlock], out[LoadedRoom::kChannels][kBlock];
  for (int i = 0; i < kBlock; ++i) block[i] = float(i % 7) / 7 - 0.4f;
  for (int b = 0; b < 100; ++b) room->process(block, out);
  room->reset();
  const float silent[kBlock] = {};
  float loudest = 0;
  for (int b = 0; b < 300; ++b) {
    room->process(silent, out);
    for (const auto& c : out)
      for (float v : c) loudest = std::max(loudest, std::fabs(v));
  }
  expect(loudest == 0, "a reset forgets");

  // In the reverb: it takes the place of the tail, and is silent again once it has rung.
  const Set set = Set().with(kBlend, 1);
  auto reverb = std::make_unique<Harmattan>();
  reverb->set(set.p);
  load(reverb->room(), response(1, 12000));
  expect(reverb->earlyLevel() == 0, "a loaded room has no added reflections");
  const Field first = run(*reverb, {1.f}, 48000);
  double early = 0, late = 0;
  for (int i = 0; i < 48000; ++i) (i < 12000 + kBlock ? early : late) += double(first.ch[0][size_t(i)]) * first.ch[0][size_t(i)];
  expect(early > 0.01 && late < 1e-12, "it rings as long as the response and no longer");
  // Mono is ahead: the field's third channel to the front, none to the side.
  double ahead = 0, side = 0;
  for (int i = 0; i < 12000; ++i) {
    ahead += std::fabs(first.ch[3][size_t(i)]);
    side += std::fabs(first.ch[1][size_t(i)]);
  }
  expect(ahead > 0 && side < 1e-4 * ahead, "a mono response is heard from ahead");
  reverb->clear();
  const Field again = run(*reverb, {1.f}, 48000);
  expect(again.ch[0] == first.ch[0], "the same every run");

  // A response of unit energy, as the app stores them, against the hall on the same noise.
  auto lufs = [](Harmattan& h) {
    const Field f = run(h, noise(8, 0.1f), 8 * 48000);
    LoudnessMeter meter;
    meter.push(f.ch[0].data() + 4 * 48000, f.ch[0].data() + 4 * 48000, 4 * 48000);
    return meter.integrated();
  };
  auto hall = std::make_unique<Harmattan>();
  hall->set(set.p);
  reverb->clear();
  load(reverb->room(), response(1, 96000));
  const double built = lufs(*hall), loaded = lufs(*reverb);
  std::printf("  hall %.2f LUFS, loaded %.2f LUFS\n", built, loaded);
  expect(std::fabs(built - loaded) <= 1.5, "a loaded room is as loud as the built ones within 1.5 dB");
}

}  // namespace

int main() {
  decays();
  tones();
  loudness();
  behaviour();
  sweeps();
  rooms();
  return result();
}
