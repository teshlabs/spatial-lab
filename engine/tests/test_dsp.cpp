// Checks each block against a known answer. Build: g++ -std=c++17 -O2 test_dsp.cpp -o t && ./t
#include "../dsp.h"
#include <cstdio>
static int bad = 0;
static void near(const char* what, double got, double want, double tol) {
  const bool ok = std::fabs(got - want) <= tol;
  std::printf("%s  %s: %.4f (want %.4f)\n", ok ? "ok  " : "FAIL", what, got, want);
  bad += !ok;
}
template <class F> static double levelDb(F f, float hz) {
  double e = 0; const int n = 96000;
  for (int i = 0; i < n; ++i) { const double y = f(0.1f * std::sin(2 * kPi * hz * i / 48000.f)); if (i >= n / 2) e += y * y; }
  return 10 * std::log10(e / (n / 2) / 0.005);
}
int main() {
  float g[16]; encode3(0, 0, g);
  near("front: W", g[0], 1, 1e-6); near("front: X", g[3], 1, 1e-6); near("front: Y", g[1], 0, 1e-6);
  encode3(kPi / 2, 0, g); near("left: Y", g[1], 1, 1e-6);
  { Bell b; b.set(48000, 1000, 1, 6); near("bell peak dB", levelDb([&](float x) { return b.tick(x); }, 1000), 6, 0.02); }
  { Bell b; b.set(48000, 1000, 1, 6); near("bell far away dB", levelDb([&](float x) { return b.tick(x); }, 50), 0, 0.05); }
  for (int t = 0; t < 3; ++t) {
    Compressor c; c.type = Compressor::Type(t); c.knee = 0; if (t == 1) { c.attMs = 0.05f; c.relMs = 50; }
    for (int i = 0; i < 48000 * 10; ++i) c.tick(dbToGain(-10));
    near("compressor settled dB", gainToDb(c.lastOut) + 10, -7.5, 0.05);
  }
  { Saturator s; const Saturator::Table table;
    near("saturator is clean when quiet dB", levelDb([&](float x) { return s.tick(table, x * 0.01f, 1) * 100; }, 200), 0, 0.02); }
  { SpaceReverb r; r.damp = 0; r.set(48000, 2); const int n = 120000; std::vector<double> e(n); float o[16];
    for (int i = 0; i < n; ++i) { r.tick(i == 0, o); for (float v : o) e[i] += v * v; }
    for (int i = n - 2; i >= 0; --i) e[i] += e[i + 1];
    int a = 0, b = 0; for (int i = 0; i < n && !b; ++i) { const double d = 10 * std::log10(e[i] / e[0]); if (!a && d < -5) a = i; if (d < -35) b = i; }
    near("reverb time seconds", (b - a) / 48000.0 * 2, 2, 0.05); }
  std::printf(bad ? "%d failed\n" : "all passed\n", bad);
  return bad != 0;
}
