#pragma once
#include <cmath>
#include <vector>
#include <algorithm>
constexpr float kPi = 3.14159265358979f;
inline float dbToGain(float db) { return std::pow(10.f, db / 20.f); }
inline float gainToDb(float g) { return 20.f * std::log10(std::max(g, 1e-9f)); }

// direction -> 16 gains (3rd order, ACN order, SN3D scale).
// az: + is left, el: + is up, in radians. Matches the open renderer's filters.
inline void encode3(float az, float el, float g[16]) {
  const float x = std::cos(az) * std::cos(el), y = std::sin(az) * std::cos(el), z = std::sin(el);
  const float a = std::sqrt(3.f), b = std::sqrt(5.f / 8.f), c = std::sqrt(15.f), d = std::sqrt(3.f / 8.f);
  g[0] = 1;  g[1] = y;  g[2] = z;  g[3] = x;
  g[4] = a * x * y;  g[5] = a * y * z;  g[6] = 0.5f * (3 * z * z - 1);
  g[7] = a * x * z;  g[8] = 0.5f * a * (x * x - y * y);
  g[9] = b * y * (3 * x * x - y * y);  g[10] = c * x * y * z;
  g[11] = d * y * (5 * z * z - 1);  g[12] = 0.5f * z * (5 * z * z - 3);
  g[13] = d * x * (5 * z * z - 1);  g[14] = 0.5f * c * z * (x * x - y * y);
  g[15] = b * x * (x * x - 3 * y * y);
}

// glide every gain across the block, so movement is continuous.
inline void addToBus(const float* in, int n, float now[16], const float target[16], float* bus[16]) {
  for (int h = 0; h < 16; ++h) {
    const float step = (target[h] - now[h]) / n;
    for (int i = 0; i < n; ++i) bus[h][i] += in[i] * (now[h] + step * (i + 1));
    now[h] = target[h];
  }
}

// parametric EQ band (state-variable form: stays stable while you sweep it).
struct Bell {
  float a1, a2, a3, m1, s1 = 0, s2 = 0;
  void set(float fs, float hz, float q, float db) {
    const float A = std::pow(10.f, db / 40.f), g = std::tan(kPi * hz / fs), k = 1 / (q * A);
    a1 = 1 / (1 + g * (g + k));  a2 = g * a1;  a3 = g * a2;  m1 = k * (A * A - 1);
  }
  float tick(float x) {
    const float v3 = x - s2, v1 = a1 * s1 + a2 * v3, v2 = s2 + a2 * s1 + a3 * v3;
    s1 = 2 * v1 - s1;  s2 = 2 * v2 - s2;
    return x + m1 * v1;
  }
};

// one compressor, three characters.
struct Compressor {
  enum Type { Clean, Fet, Opto } type = Clean;
  float T = -20, R = 4, knee = 6, attMs = 10, relMs = 120, fs = 48000;
  float fast = 0, slow = 0, lastOut = 0;
  float coef(float ms) const { return std::exp(-1.f / (0.001f * ms * fs)); }
  float curve(float x) const {                     // dB in -> dB of reduction
    const float over = x - T, s = 1 - 1 / R;
    if (2 * over <= -knee) return 0;
    if (2 * over < knee) { const float k = over + knee / 2; return s * k * k / (2 * knee); }
    return s * over;
  }
  float curveFeedback(float y) const {             // same ratio, read from the output
    const float over = y - T;
    return over > 0 ? (R - 1) * over : 0;
  }
  float tick(float x) {
    // Feedback: the detector listens to what already came out, as the FET design does.
    const float want = type == Fet ? curveFeedback(gainToDb(std::fabs(lastOut)))
                                   : curve(gainToDb(std::fabs(x)));
    if (type == Opto) {
      // A photocell lets go in two stages: quickly at first, then slowly.
      // The slow part only charges up after long compression, so it has memory.
      fast = want > fast ? want + (fast - want) * coef(10) : want + (fast - want) * coef(60);
      slow = want > slow ? want + (slow - want) * coef(400) : want + (slow - want) * coef(2500);
      lastOut = x * dbToGain(-(0.5f * fast + 0.5f * slow));
    } else {
      fast = want + (fast - want) * coef(want > fast ? attMs : relMs);
      lastOut = x * dbToGain(-fast);
    }
    return lastOut;
  }
};

// tanh saturation with first-order antiderivative anti-aliasing.
struct Saturator {
  double x1 = 0;
  static double F(double x) { x = std::fabs(x); return x + std::log1p(std::exp(-2 * x)) - std::log(2.0); }
  float tick(float in, float drive) {
    const double x = in * drive, d = x - x1;
    const double y = std::fabs(d) > 1e-5 ? (F(x) - F(x1)) / d : std::tanh(0.5 * (x + x1));
    x1 = x;
    return float(y);
  }
};

// 16-line reverb. Each line comes out of its own direction in space.
struct SpaceReverb {
  static constexpr int N = 16;
  std::vector<float> line[N];  int pos[N] = {};  float g[N], lp[N] = {}, damp = 0.25f;
  void set(float fs, float rt60) {
    static const int len[N] = {1009,1129,1259,1381,1511,1637,1777,1907,2039,2179,2309,2447,2593,2729,2851,2999};
    for (int i = 0; i < N; ++i) {
      line[i].assign(len[i], 0.f);
      g[i] = std::pow(10.f, -3.f * len[i] / (fs * rt60));   // 60 dB down after rt60 seconds
    }
  }
  void tick(float in, float out[N]) {
    float sum = 0;
    for (int i = 0; i < N; ++i) {
      lp[i] += (1 - damp) * (line[i][pos[i]] - lp[i]);      // highs die first, like a real room
      out[i] = lp[i] * g[i];  sum += out[i];
    }
    for (int i = 0; i < N; ++i) {
      line[i][pos[i]] = in + out[i] - (2.f / N) * sum;      // lossless mixing matrix
      if (++pos[i] == (int)line[i].size()) pos[i] = 0;
    }
  }
};
