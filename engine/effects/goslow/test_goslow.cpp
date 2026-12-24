// Go Slow against its own curve: what comes out is the sound at the song time plus the offset the
// pattern gives, to the sample; joins make no step of their own; the loop point brings it home.
#include <algorithm>
#include <cmath>
#include <cstdio>
#include <memory>
#include <vector>
#include "../../tests/check.h"
#include "goslow.h"

struct Set {
  int step[goslow::kSteps] = {0, 1, 0, 2, 0, 1, 3, 4, 0, 1, 0, 0, 1, 3, 0, 2};
  float smooth = 12, gate = 1, swing = 0.55f, drop = -24, wander = 0, blend = 1, samples = 3000;
};

static std::vector<float> params(const Set& s) {
  std::vector<float> p(goslow::kParams, 0.f);
  for (int k = 0; k < goslow::kSteps; ++k) p[size_t(k)] = float(s.step[k]);
  p[goslow::kSmooth] = s.smooth;
  p[goslow::kGate] = s.gate;
  p[goslow::kSwing] = s.swing;
  p[goslow::kDrop] = s.drop;
  p[goslow::kWander] = s.wander;
  p[goslow::kBlend] = s.blend;
  p[goslow::kSamples] = s.samples;
  return p;
}

struct Run {
  std::vector<float> out;
  goslow::Pattern pattern;
  int late;
};

// `song` gives the sound at a song time. It is fed as far ahead as the plugin asks.
template <class Song>
static Run run(const Set& s, int n, Song song, int block = 128, bool on = true) {
  auto slow = std::make_unique<goslow::Slow>();
  auto memory = std::make_unique<goslow::Memory>();
  slow->attach(memory.get());
  slow->set(params(s).data());
  Run r;
  r.late = slow->latency();
  r.out.resize(size_t(n));
  // What the engine does on starting: feeds what reading ahead skips, unheard.
  std::vector<float> ahead(static_cast<size_t>(r.late));
  for (int i = 0; i < r.late; ++i) ahead[size_t(i)] = song(i);
  float* one = ahead.data();
  for (int done = 0; done < r.late; done += 128) {
    float* at = one + done;
    slow->process(&at, 1, std::min(128, r.late - done), done - r.late, on);
  }
  for (int i = 0; i < n; ++i) r.out[size_t(i)] = song(i + r.late);
  for (int done = 0; done < n; done += block) {
    float* at = r.out.data() + done;
    slow->process(&at, 1, std::min(block, n - done), done, on);
  }
  r.pattern.samples = int(s.samples);
  r.pattern.swing = s.swing;
  r.pattern.drop = s.drop;
  for (int k = 0; k < goslow::kSteps; ++k) r.pattern.step[k] = uint8_t(s.step[k]);
  r.pattern.prepare();
  return r;
}

int main() {
  const auto ramp = [](int t) { return float(t) * 1e-6f; };
  for (bool skips : {false, true}) {
    Set s;
    if (skips) s.step[0] = s.step[2] = s.step[9] = goslow::kSkip;
    const int length = 3000 * 16;
    const Run r = run(s, length * 3, ramp);
    double worst = 0;
    int checked = 0;
    checked = 0;
    for (int t = length; t < length * 3; ++t) {
      int k;
      const double u = t % length, offset = r.pattern.offset(u, k);
      if (u - r.pattern.start[k] < s.smooth * 48) continue;   // crossing a join
      worst = std::max(worst, std::fabs(double(r.out[size_t(t)]) * 1e6 - (t + offset)));
      ++checked;
    }
    std::printf("      %d samples checked, the pattern reads %d ahead at most\n", checked, r.late - 2);
    near("furthest from the drawn position, samples", worst, 0, 0.6);
    double home = 0;
    for (int t = length * 2; t < length * 2 + int(s.smooth * 48) / 4; ++t) {
      int k;
      home = std::max(home, std::fabs(r.pattern.offset(0, k)));
    }
    if (!skips) near("offset at the loop point", home, 0, 0);
    if (skips) expect(r.late > 2900, "Skips are read ahead");
  }
  {
    // Every kind of step after every other, on a tone: the steps between samples are its own.
    Set s;
    const int order[16] = {0, 0, 1, 1, 2, 2, 3, 3, 4, 4, 0, 3, 1, 4, 2, 0};
    std::copy(order, order + 16, s.step);
    s.smooth = 5;
    const auto tone = [](int t) { return 0.5f * float(std::sin(2 * 3.141592653589793 * 220 * t / 48000)); };
    const Run r = run(s, 3000 * 16 * 3, tone);
    double own = 0.5 * 2 * 3.141592653589793 * 220 / 48000, most = 0;
    for (size_t i = 1; i < r.out.size(); ++i) most = std::max(most, double(std::fabs(r.out[i] - r.out[i - 1])));
    // Crossing between two takes of the tone adds the slope of the crossing itself, at most when
    // they are opposite. A jump would be far larger than that.
    const double crossing = 3.141592653589793 / 2 / (s.smooth * 48) * 2 * 0.5;
    std::printf("      largest step %.5f: the tone's own %.5f and the crossing's %.5f\n", most, own, crossing);
    expect(most < 1.02 * (own + crossing), "no step larger than the signal's own and the crossing's");
    for (float gate : {0.5f, 0.2f}) {
      s.gate = gate;
      const Run g = run(s, 3000 * 16 * 2, tone);
      double worst = 0;
      for (size_t i = 1; i < g.out.size(); ++i) worst = std::max(worst, double(std::fabs(g.out[i] - g.out[i - 1])));
      std::printf("      gate %.0f%%: largest step %.5f\n", 100 * gate, worst);
      expect(worst < 1.3 * own, "nor when gated");
    }
  }
  {
    // The pattern is changed while it plays, to one that needs less read ahead. The host goes back
    // over the difference, as it does, and what is heard carries on exactly.
    Set skips;
    skips.step[1] = skips.step[5] = goslow::kSkip;
    Set plain;
    auto slow = std::make_unique<goslow::Slow>();
    auto memory = std::make_unique<goslow::Memory>();
    slow->attach(memory.get());
    slow->set(params(skips).data());
    int late = slow->latency();
    float block[128];
    float* at = block;
    const auto feed = [&](int from, int count) {
      for (int i = 0; i < count; ++i) block[i] = ramp(from + i);
      slow->process(&at, 1, count, from - late, true);
    };
    int fed = 0;
    double worst = 0;
    goslow::Pattern drawn;
    drawn.samples = 3000;
    drawn.swing = plain.swing;
    drawn.drop = plain.drop;
    for (int k = 0; k < goslow::kSteps; ++k) drawn.step[k] = uint8_t(plain.step[k]);
    drawn.prepare();
    for (int position = 0; position < 96000; position += 128) {
      if (position == 25600) {
        slow->set(params(plain).data());
        expect(slow->latency() < late, "the new pattern reads less far ahead");
        late = slow->latency();
      }
      for (; fed < late; fed += 128) feed(position + fed, std::min(128, late - fed));
      fed = late;
      feed(position + late, 128);
      if (position < 32000) continue;
      for (int i = 0; i < 128; ++i) {
        int k;
        const double u = (position + i) % drawn.length(), offset = drawn.offset(u, k);
        if (u - drawn.start[k] >= plain.smooth * 48) worst = std::max(worst, std::fabs(double(block[i]) * 1e6 - (position + i + offset)));
      }
    }
    near("after the change: furthest from the new curve, samples", worst, 0, 0.6);
  }
  {
    Set s;
    s.blend = 0;
    const Run r = run(s, 48000, ramp);
    double apart = 0;
    for (int t = 0; t < 48000; ++t) apart = std::max(apart, double(std::fabs(r.out[size_t(t)] - ramp(t))));
    near("at blend nothing: furthest from the sound at its own time", apart, 0, 0);
    const Run off = run(Set(), 48000, ramp, 128, false);
    apart = 0;
    for (int t = 0; t < 48000; ++t) apart = std::max(apart, double(std::fabs(off.out[size_t(t)] - ramp(t))));
    near("off: the same", apart, 0, 0);
  }
  {
    const auto tone = [](int t) { return 0.3f * float(std::sin(0.05 * t)); };
    const Run a = run(Set(), 96000, tone), b = run(Set(), 96000, tone, 61);
    double apart = 0;
    for (size_t i = 0; i < a.out.size(); ++i) apart = std::max(apart, double(std::fabs(a.out[i] - b.out[i])));
    near("the same in blocks of 61 as of 128", apart, 0, 0);
  }
  return result();
}
