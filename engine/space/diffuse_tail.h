#pragma once
// The tail of a room in the second room model, made when the room is chosen: noise that decays in
// each octave by the room's time for it, shaped so that the two ears hear of it what a head hears
// in a diffuse field (the level at each frequency, and how alike the ears are), at the level of
// Barron's revised theory (Barron and Lee, J. Acoust. Soc. Am. 84, 1988). It is then played by
// partitioned convolution: blocks of 128 for the first 2048 taps and of 1024 after, with no delay.
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <iterator>
#include <memory>
#include <vector>
#include "../core/fft.h"
#include "environment.h"
#include "measured_rooms.h"

namespace rooms {

constexpr int kBands = 9;   // the octaves from 63 Hz to 16 kHz

// ISO 9613-1: what air takes from a sound, in decibels a metre, at 20 degrees C, half humidity and
// one atmosphere.
inline double airLoss(double hz) {
  constexpr double kT = 293.15, kT0 = 293.15, kHumidity = 50;
  const double saturation = std::pow(10.0, -6.8346 * std::pow(273.16 / kT, 1.261) + 4.6151);
  const double h = kHumidity * saturation;
  const double oxygen = 24 + 4.04e4 * h * (0.02 + h) / (0.391 + h);
  const double nitrogen = std::pow(kT / kT0, -0.5) * (9 + 280 * h * std::exp(-4.170 * (std::pow(kT / kT0, -1.0 / 3) - 1)));
  const double f2 = hz * hz;
  return 8.686 * f2 *
         (1.84e-11 * std::sqrt(kT / kT0) +
          std::pow(kT / kT0, -2.5) * (0.01275 * std::exp(-2239.1 / kT) / (oxygen + f2 / oxygen) +
                                      0.1068 * std::exp(-3352.0 / kT) / (nitrogen + f2 / nitrogen)));
}

// The seconds each octave takes to fall 60 dB, from a room's low, middle and high times. The
// low one holds up to 250 Hz, the middle one at 500 Hz and 1 kHz, and the high one at 8 kHz,
// with even steps to it through 2 and 4 kHz: a real room's times do not jump between octaves.
// The octave at 16 kHz loses more to the air, by Sabine's formula.
inline void decays(float low, float mid, float high, float out[kBands]) {
  const float step = std::cbrt(std::max(high, 0.02f) / std::max(mid, 0.02f));
  const float given[8] = {low, low, low, mid, mid, mid * step, mid * step * step, high};
  std::copy(given, given + 8, out);
  const double more = (airLoss(16000) - airLoss(8000)) / 4.343;   // energy, a metre
  out[8] = float(1 / (1 / std::max(high, 0.02f) + 4 * more / 0.161));
}

// What a head hears of a diffuse field: two filters, the sum and difference of whose outputs are
// the two ears' tails. Linear in phase, so each delays by half its length.
struct HeadShape {
  // Long enough to tell 500 Hz from 125 Hz, where the ears of a diffuse field part company.
  static constexpr int kTaps = 1024;
  static constexpr int kPoints = kTaps / 2 + 1;
  float same[kTaps] = {}, apart[kTaps] = {};
  float level = 1;   // the mean power of the head from 500 Hz to 4 kHz
  HeadShape() { same[kTaps / 2] = apart[kTaps / 2] = 0.70710678f; }

  // `power` is the mean of the two ears' powers over every direction, and `both` of the real part
  // of one times the other's conjugate, at bins of 48000 / kTaps Hz.
  void design(const double power[kPoints], const double both[kPoints]) {
    Fft<kTaps> fft;
    float a[kPoints], b[kPoints], none[kPoints] = {};
    double sum = 0;
    for (int k = 11; k <= 85; ++k) sum += power[k];
    level = float(sum / 75);
    for (int k = 0; k < kPoints; ++k) {
      // Over a sixth of an octave, which is as fine as the ear hears a tail's colour.
      const int from = std::max(0, int(std::floor(k / 1.059))), to = std::min(kPoints - 1, int(std::ceil(k * 1.059)));
      double p = 0, c = 0;
      for (int i = from; i <= to; ++i) p += power[i], c += both[i];
      const double alike = std::max(-1.0, std::min(1.0, p > 0 ? c / p : 0));
      p /= to - from + 1;
      const float turn = k % 2 ? -1.f : 1.f;   // half the length late
      a[k] = turn * float(std::sqrt(p * (1 + alike) / 2));
      b[k] = turn * float(std::sqrt(p * (1 - alike) / 2));
    }
    fft.inverse(a, none, same);
    fft.inverse(b, none, apart);
    for (int i = 0; i < kTaps; ++i) {
      const float window = 0.5f - 0.5f * std::cos(6.2831853f * float(i) / kTaps);
      same[i] *= window;
      apart[i] *= window;
    }
  }
};

class Tail {
 public:
  static constexpr int kRate = 48000;
  static constexpr int kMost = 8 * kRate;
  static constexpr int kShort = 128, kShortCount = 16, kLong = 1024;
  static constexpr int kStart = kShort * kShortCount;
  static constexpr int kLongCount = (kMost - kStart + kLong - 1) / kLong;

  // One second-order section of an edge.
  struct Edge {
    // In double, so that the browser and the phone make the same tail to the last bit of a float.
    double b0 = 1, b1 = 0, b2 = 0, a1 = 0, a2 = 0, s1 = 0, s2 = 0;
    void set(double hz, double quality, bool high) {
      const double k = std::tan(3.14159265358979323846 * std::min(hz, 0.45 * 48000) / 48000), q = 1 / quality;
      const double norm = 1 / (1 + q * k + k * k);
      b0 = (high ? 1 : k * k) * norm;
      b1 = high ? -2 * b0 : 2 * b0;
      b2 = b0;
      a1 = 2 * (k * k - 1) * norm;
      a2 = (1 - q * k + k * k) * norm;
    }
    void lowpass(double hz, double quality) { set(hz, quality, false); }
    void highpass(double hz, double quality) { set(hz, quality, true); }
    double tick(double x) {
      const double y = b0 * x + s1;
      s1 = b1 * x - a1 * y + s2 + 1e-30;
      s2 = b2 * x - a2 * y;
      return y;
    }
  };

  Tail()
      : filterShort_(size_t(kShortCount) * 2 * kShortStride),
        inShort_(size_t(kShortCount) * kShortStride),
        filterLong_(size_t(kLongCount) * 2 * kLongStride),
        inLong_(size_t(kLongCount) * kLongStride),
        ring_(2 * kRing) {}

  // `volume` in cubic metres; `level` multiplies the whole. Takes memory and time: for a change
  // of room, never for every block.
  void design(const HeadShape& head, const float seconds[kBands], float volume, float level = 1) {
    std::vector<float> ear[2];
    make(head, seconds, std::min(0.001f * std::sqrt(std::max(volume, 1.f)), 0.08f), volume, nullptr, level, ear);
    load(ear[0], ear[1]);
  }

  // A measured room: its first 80 ms as measured, heard through the head's field filters
  // (`field` is [ear][channel][256] for the four first-order channels), then a tail of the
  // measured decays and levels.
  void measured(const HeadShape& head, const Measured& room, const float* field) {
    std::vector<float> ear[2];
    make(head, room.seconds, 0.08f, 1, room.late, 1, ear);
    std::vector<float> early[4];
    for (int c = 0; c < 4; ++c) {
      early[c].resize(std::size(room.early[c]));
      for (size_t i = 0; i < early[c].size(); ++i) early[c][i] = room.scale * float(room.early[c][i]);
    }
    std::vector<float> heard[2];
    decode(early, field, heard);
    // First-order filters through a head do not keep the level of a full field: it is set so
    // that the ears take from these 80 ms what a diffuse field of the same energy gives them.
    const auto middle = [](const std::vector<float>& x) {   // energy from 350 Hz to 2.8 kHz
      Edge cuts[4];
      cuts[0].highpass(354, 0.5412), cuts[1].highpass(354, 1.3066);
      cuts[2].lowpass(2828, 0.5412), cuts[3].lowpass(2828, 1.3066);
      double sum = 0;
      for (float v : x) {
        double y = v;
        for (Edge& cut : cuts) y = cut.tick(y);
        sum += y * y;
      }
      return sum;
    };
    const double pressure = middle(early[0]), got = 0.5 * (middle(heard[0]) + middle(heard[1]));
    const float right = got > 0 ? float(std::sqrt(pressure * head.level / got)) : 1.f;
    for (int e = 0; e < 2; ++e) {
      if (ear[e].size() < heard[e].size()) ear[e].resize(heard[e].size(), 0.f);
      for (size_t i = 0; i < heard[e].size(); ++i) ear[e][i] += right * heard[e][i];
    }
    load(ear[0], ear[1]);
  }

  // A car: the low notes its cabin holds, and the glass and seats near by; no tail. `space` is
  // the cabin and `seconds` how long it rings. Songs made with it keep it.
  void car(const environment::Space& space, float seconds, const float* field) {
    std::vector<float> ear[2];
    cabin(space, seconds, field, ear);
  }

  // A car as four real ones measure: the same notes, glass and seats, and after them the dense
  // reflections a cabin goes on returning for a twentieth of a second. The cars are an Alfa Romeo
  // 146, a Honda CR-V, a Smart forfour and a Volkswagen Golf, by their impulse responses in
  // CAVEMOVE (FORTH-ICS, CC BY 4.0, Zenodo 17404917). The times below are not the cars' own: they
  // are those at which this response, measured as theirs were, reads as theirs do
  // (engine/tests/test_rooms.cpp).
  void car(const HeadShape& head, const environment::Space& space, const float* field) {
    static constexpr float kShaped[kBands] = {0.20f, 0.20f, 0.13f, 0.095f, 0.070f, 0.053f, 0.052f, 0.050f, 0.045f};
    const float volume = (space.front + space.back) * (space.left + space.right) * (space.up + space.down);
    std::vector<float> ear[2];
    make(head, kShaped, 0.012f, volume, nullptr, 1, ear);
    cabin(space, 0.15f, field, ear);
  }

  // When the tail starts, in seconds after the direct sound.
  float mixing() const { return mix_; }

  void load(const std::vector<float>& left, const std::vector<float>& right) {
    const int length = std::min<int>(kMost, int(left.size()));
    const std::vector<float>* ears[2] = {&left, &right};
    shortCount_ = std::min(kShortCount, (length + kShort - 1) / kShort);
    longCount_ = length > kStart ? std::min(kLongCount, (length - kStart + kLong - 1) / kLong) : 0;
    for (int ear = 0; ear < 2; ++ear) {
      for (int p = 0; p < shortCount_; ++p) {
        float block[2 * kShort] = {};
        for (int i = 0; i < kShort && p * kShort + i < length; ++i) block[i] = (*ears[ear])[size_t(p * kShort + i)];
        float* f = &filterShort_[size_t(p * 2 + ear) * kShortStride];
        short_.forward(block, f, f + kShortPad);
      }
      for (int p = 0; p < longCount_; ++p) {
        float block[2 * kLong] = {};
        for (int i = 0; i < kLong && kStart + p * kLong + i < length; ++i) block[i] = (*ears[ear])[size_t(kStart + p * kLong + i)];
        float* f = &filterLong_[size_t(p * 2 + ear) * kLongStride];
        long_.forward(block, f, f + kLongPad);
      }
    }
  }

  void clear() {
    std::fill(inShort_.begin(), inShort_.end(), 0.f);
    std::fill(inLong_.begin(), inLong_.end(), 0.f);
    std::fill(ring_.begin(), ring_.end(), 0.f);
    std::fill(last_, last_ + kShort, 0.f);
    std::fill(gather_, gather_ + 2 * kLong, 0.f);
    slot_ = longSlot_ = gathered_ = 0;
    at_ = 0;
    quiet_ = kQuietLong;
  }

  // Adds the tail of one block of the sound to the two ears.
  void process(const float* in, float* left, float* right) {
    const bool silent = std::all_of(in, in + kShort, [](float v) { return std::fabs(v) < 1e-9f; });
    quiet_ = silent ? std::min(quiet_ + 1, kQuietLong) : 0;
    // Silent for longer than the tail is long, there is nothing to work out.
    if (quiet_ > (longCount_ + 3) * (kLong / kShort) + shortCount_) return;
    float block[2 * kShort];
    std::copy(last_, last_ + kShort, block);
    std::copy(in, in + kShort, block + kShort);
    std::copy(in, in + kShort, last_);
    slot_ = (slot_ + 1) % kShortCount;
    float* x = &inShort_[size_t(slot_) * kShortStride];
    short_.forward(block, x, x + kShortPad);
    float* out[2] = {left, right};
    for (int ear = 0; ear < 2; ++ear) {
      float re[kShortPad] = {}, im[kShortPad] = {}, time[2 * kShort];
      for (int p = 0; p < shortCount_; ++p)
        multiply(&inShort_[size_t((slot_ - p + kShortCount) % kShortCount) * kShortStride],
                 &filterShort_[size_t(p * 2 + ear) * kShortStride], re, im, kShortPad);
      short_.inverse(re, im, time);
      float* ring = &ring_[size_t(ear) * kRing];
      for (int i = 0; i < kShort; ++i) {
        const size_t here = (at_ + size_t(i)) & (kRing - 1);
        out[ear][i] += time[kShort + i] + ring[here];
        ring[here] = 0;
      }
    }
    std::copy(in, in + kShort, gather_ + kLong + gathered_);
    gathered_ += kShort;
    at_ += kShort;
    if (gathered_ < kLong) return;
    gathered_ = 0;
    if (longCount_ > 0) {
      longSlot_ = (longSlot_ + 1) % kLongCount;
      float* spectrum = &inLong_[size_t(longSlot_) * kLongStride];
      long_.forward(gather_, spectrum, spectrum + kLongPad);
      // This block's share of the far tail belongs 2048 samples after its start: 1024 from now.
      for (int ear = 0; ear < 2; ++ear) {
        float re[kLongPad] = {}, im[kLongPad] = {}, time[2 * kLong];
        for (int p = 0; p < longCount_; ++p)
          multiply(&inLong_[size_t((longSlot_ - p + kLongCount) % kLongCount) * kLongStride],
                   &filterLong_[size_t(p * 2 + ear) * kLongStride], re, im, kLongPad);
        long_.inverse(re, im, time);
        float* ring = &ring_[size_t(ear) * kRing];
        for (int i = 0; i < kLong; ++i) ring[(at_ + size_t(kLong + i)) & (kRing - 1)] += time[kLong + i];
      }
    }
    std::copy(gather_ + kLong, gather_ + 2 * kLong, gather_);
  }

 private:
  // Adds the cabin's glass, seats and low notes to what `ear` holds, and loads the whole.
  void cabin(const environment::Space& space, float seconds, const float* field, std::vector<float> ear[2]) {
    const int length = int(0.3f * kRate);
    std::vector<float> sound[4];
    for (auto& s : sound) s.assign(size_t(length), 0.f);
    // A dashboard speaker's place; the listener is at the origin.
    const float source[3] = {0.7f, -0.2f, -0.25f};
    const float walls[3][2] = {{space.front, -space.back}, {space.left, -space.right}, {space.up, -space.down}};
    // Glass in front and to the sides, seats behind, a lined roof and a carpeted floor.
    const int finish[3][2] = {{2, 10}, {2, 2}, {11, 4}};
    const float direct = std::sqrt(source[0] * source[0] + source[1] * source[1] + source[2] * source[2]);
    const float fall = 6.9078f / std::max(seconds, 0.03f);
    for (int i = -3; i <= 3; ++i)
      for (int j = -3; j <= 3; ++j)
        for (int k = -3; k <= 3; ++k) {
          const int order[3] = {i, j, k};
          if (std::abs(i) + std::abs(j) + std::abs(k) == 0 || std::abs(i) + std::abs(j) + std::abs(k) > 3) continue;
          float at[3], kept = 1;
          for (int a = 0; a < 3; ++a) {
            const float size = walls[a][0] - walls[a][1], from = source[a] - walls[a][1];
            const int n = order[a];
            at[a] = walls[a][1] + (n % 2 == 0 ? float(n) * size + from : float(n + 1) * size - from);
            // Which of the two surfaces each of the bounces on this axis met.
            for (int b = 0; b < std::abs(n); ++b) {
              const int side = (n > 0) == (b % 2 == 0) ? 0 : 1;
              kept *= std::sqrt(1 - environment::material(finish[a][side])[1]);
            }
          }
          const float travel = std::sqrt(at[0] * at[0] + at[1] * at[1] + at[2] * at[2]);
          const int delay = int((travel - direct) / 343.f * kRate + 0.5f);
          if (delay < 0 || delay >= length) continue;
          const float gain = kept / std::max(travel, 0.3f) * std::exp(-fall * float(delay) / kRate);
          sound[0][size_t(delay)] += gain;
          for (int a = 1; a < 4; ++a) sound[a][size_t(delay)] += gain * at[a == 1 ? 1 : a == 2 ? 2 : 0] / travel;
        }
    // The modes of the cabin up to 250 Hz, heard alike by both ears, with the energy a room of
    // this size and time holds in that band.
    const float size[3] = {walls[0][0] - walls[0][1], walls[1][0] - walls[1][1], walls[2][0] - walls[2][1]};
    std::vector<float> modes(size_t(length), 0.f);
    for (int i = 0; i < 4; ++i)
      for (int j = 0; j < 3; ++j)
        for (int k = 0; k < 3; ++k) {
          if (i + j + k == 0) continue;
          const float n[3] = {float(i), float(j), float(k)};
          float hz = 0, shape = 1;
          for (int a = 0; a < 3; ++a) {
            hz += n[a] * n[a] / (size[a] * size[a]);
            shape *= std::cos(3.14159265f * n[a] * (source[a] - walls[a][1]) / size[a]) *
                     std::cos(3.14159265f * n[a] * (0 - walls[a][1]) / size[a]);
          }
          hz = 171.5f * std::sqrt(hz);
          if (hz > 250) continue;
          for (int t = 0; t < length; ++t)
            modes[size_t(t)] += shape * std::exp(-fall * float(t) / kRate) * std::sin(6.2831853f * hz * float(t) / kRate);
        }
    double energy = 0;
    for (float v : modes) energy += double(v) * v;
    const float volume = size[0] * size[1] * size[2];
    const float want = 312.f * seconds / volume * 250.f / (kRate / 2);
    const float gain = energy > 0 ? float(std::sqrt(want / energy)) : 0.f;
    for (int t = 0; t < length; ++t) sound[0][size_t(t)] += gain * modes[size_t(t)];
    for (int e = 0; e < 2; ++e)
      if (ear[e].size() < size_t(length)) ear[e].resize(size_t(length), 0.f);
    decode(sound, field, ear);
    load(ear[0], ear[1]);
    mix_ = 0;
  }

  // The noise tail of the decays given, starting `mixing` seconds after the direct sound.
  void make(const HeadShape& head, const float seconds[kBands], float mixing, float volume, const float* late, float level,
            std::vector<float> ear[2]) {
    float longest = 0.05f;
    for (int b = 0; b < kBands; ++b) longest = std::max(longest, seconds[b]);
    // Reflections are too dense to tell apart after about the square root of the volume in
    // milliseconds (Polack, 1992); the tail starts there.
    mix_ = mixing;
    const int start = std::max(0, int(mix_ * kRate) - HeadShape::kTaps / 2);
    const int length = std::min(kMost, start + int(1.2f * longest * kRate) + 512);
    std::vector<float> band(size_t(length), 0.f);
    std::vector<float> part[2] = {std::vector<float>(size_t(length), 0.f), std::vector<float>(size_t(length), 0.f)};
    std::vector<float> other(size_t(length), 0.f);
    uint32_t seed[2] = {0x2545f491u, 0x9e3779b9u};
    for (int b = 0; b < kBands; ++b) {
      const double low = b ? 63.0 * (1 << b) / std::sqrt(2.0) : 0, high = b < kBands - 1 ? 63.0 * (1 << b) * std::sqrt(2.0) : 0;
      const float time = std::max(seconds[b], 0.02f);
      const double fall = std::exp(-6.9078 / (time * kRate));
      for (int side = 0; side < 2; ++side) {
        std::vector<float>& out = side ? other : band;
        // Eighth-order Butterworth edges, whose powers add to one across a crossover, steep enough
        // that a long octave does not lengthen its neighbour; each band has noise of its own, so
        // that neighbours add as powers.
        static constexpr double kQ[4] = {0.5098, 0.6013, 0.9, 2.5629};
        Edge cuts[8];
        for (int i = 0; i < 4; ++i) {
          if (low > 0) cuts[i].highpass(low, kQ[i]);
          if (high > 0) cuts[4 + i].lowpass(high, kQ[i]);
        }
        double envelope = 1;
        for (int i = 0; i < length; ++i) {
          seed[side] ^= seed[side] << 13, seed[side] ^= seed[side] >> 17, seed[side] ^= seed[side] << 5;
          float x = float(int32_t(seed[side])) / 2147483648.f;
          double y = x;
          for (Edge& cut : cuts) y = cut.tick(y);
          x = float(y);
          if (i < start) {
            out[size_t(i)] = 0;
            continue;
          }
          // In over 5 ms, so that it does not click.
          out[size_t(i)] = x * float(envelope) * std::min(1.f, float(i - start + 1) / 240.f);
          envelope *= fall;
        }
      }
      // The two sources are made exactly unrelated and of one strength, so that how alike the
      // ears are is set by the head's filters alone and not by the luck of the noise.
      double one = 0, two = 0, both = 0;
      for (int i = start; i < length; ++i) one += double(band[size_t(i)]) * band[size_t(i)], both += double(band[size_t(i)]) * other[size_t(i)];
      const float share = one > 0 ? float(both / one) : 0.f;
      for (int i = start; i < length; ++i) {
        other[size_t(i)] -= share * band[size_t(i)];
        two += double(other[size_t(i)]) * other[size_t(i)];
      }
      // Barron: the reverberant energy is 312 T / V of the direct sound's at a metre, decaying
      // from when that arrives; what had gone by when the tail starts is the reflections'.
      const double width = ((high > 0 ? high : kRate / 2.0) - low) / (kRate / 2.0);
      // A measured room brings its own energy for each octave.
      const double want = width * (late ? double(late[b]) : 312.0 * time / std::max(volume, 1.f) * std::exp(-13.816 * mix_ / time));
      const float first = one > 0 ? level * float(std::sqrt(want / one)) : 0.f;
      const float second = two > 0 ? level * float(std::sqrt(want / two)) : 0.f;
      for (int i = start; i < length; ++i) {
        part[0][size_t(i)] += first * band[size_t(i)];
        part[1][size_t(i)] += second * other[size_t(i)];
      }
    }
    const std::vector<float> a = filtered(part[0], head.same, HeadShape::kTaps), b = filtered(part[1], head.apart, HeadShape::kTaps);
    for (int e = 0; e < 2; ++e) ear[e].assign(a.size(), 0.f);
    for (size_t i = 0; i < a.size(); ++i) ear[0][i] = a[i] + b[i], ear[1][i] = a[i] - b[i];
  }

  // Adds `sound`, four channels in ACN order, to the two ears through the field filters.
  void decode(const std::vector<float> sound[4], const float* field, std::vector<float> ear[2]) const {
    // With no head, for speakers: a pair of cardioids to the two sides.
    if (!field) {
      for (int e = 0; e < 2; ++e) {
        if (ear[e].size() < sound[0].size()) ear[e].resize(sound[0].size(), 0.f);
        for (size_t i = 0; i < sound[0].size(); ++i) ear[e][i] += 0.70710678f * (sound[0][i] + (e ? -sound[1][i] : sound[1][i]));
      }
      return;
    }
    for (int e = 0; e < 2; ++e)
      for (int c = 0; c < 4; ++c) {
        const std::vector<float> out = filtered(sound[c], field + (e * 4 + c) * kFieldTaps, kFieldTaps);
        if (ear[e].size() < out.size()) ear[e].resize(out.size(), 0.f);
        for (size_t i = 0; i < out.size(); ++i) ear[e][i] += out[i];
      }
  }

  static constexpr int kFieldTaps = 256;   // the head's field filters
  static constexpr int kShortPad = kShort + 4, kShortStride = 2 * kShortPad;
  static constexpr int kLongPad = kLong + 4, kLongStride = 2 * kLongPad;
  static constexpr int kRing = 4 * kLong;
  static constexpr int kQuietLong = 1 << 30;

  static void multiply(const float* x, const float* h, float* re, float* im, int pad) {
    for (int k = 0; k < pad; ++k) {
      const float a = x[k], b = x[k + pad];
      re[k] += a * h[k] - b * h[k + pad];
      im[k] += a * h[k + pad] + b * h[k];
    }
  }

  // `x` through a filter of HeadShape's length, by overlap and add.
  std::vector<float> filtered(const std::vector<float>& x, const float* taps, int count) const {
    constexpr int kBlockIn = kLong, kSize = 2 * kLong;
    float filter[kSize] = {}, re[kLongPad] = {}, im[kLongPad] = {};
    std::copy(taps, taps + count, filter);
    long_.forward(filter, re, im);
    std::vector<float> out(x.size() + size_t(count), 0.f);
    for (size_t from = 0; from < x.size(); from += size_t(kBlockIn)) {
      float block[kSize] = {}, br[kLongPad] = {}, bi[kLongPad] = {};
      std::copy(x.begin() + long(from), x.begin() + long(std::min(x.size(), from + size_t(kBlockIn))), block);
      long_.forward(block, br, bi);
      for (int k = 0; k <= kLong; ++k) {
        const float r = br[k] * re[k] - bi[k] * im[k], i = br[k] * im[k] + bi[k] * re[k];
        br[k] = r, bi[k] = i;
      }
      long_.inverse(br, bi, block);
      for (int i = 0; i < kSize && from + size_t(i) < out.size(); ++i) out[from + size_t(i)] += block[i];
    }
    return out;
  }

  Fft<2 * kShort> short_;
  Fft<2 * kLong> long_;
  std::vector<float> filterShort_, inShort_, filterLong_, inLong_, ring_;
  float last_[kShort] = {}, gather_[2 * kLong] = {};
  int shortCount_ = 0, longCount_ = 0, slot_ = 0, longSlot_ = 0, gathered_ = 0, quiet_ = kQuietLong;
  size_t at_ = 0;
  float mix_ = 0;
};

}  // namespace rooms
