// A voice whose input has fallen silent is left out, and nothing is heard of it: its tail comes
// out in full, and when it sounds again it is as a voice that was never fed anything.
#include <algorithm>
#include <memory>
#include <vector>
#include "../space/voices.h"
#include "check.h"
#include "filters.h"

int main() {
  const HeadData data("D1");
  auto fft = std::make_unique<RealFft>();
  auto head = std::make_unique<Head>();
  head->load(*fft, data.directions.data(), data.count, data.taps.data(), data.scale);

  // The same noise, then silence, then noise again, through a voice on its own.
  constexpr int kLead = 4, kSilence = 40, kAfter = 4;
  Noise noise;
  std::vector<float> in(size_t((kLead + kSilence + kAfter) * kBlock), 0.f);
  for (int i = 0; i < kLead * kBlock; ++i) in[size_t(i)] = noise.next();
  for (int i = (kLead + kSilence) * kBlock; i < int(in.size()); ++i) in[size_t(i)] = noise.next();

  const auto play = [&](VoicePool& pool, int from, int blocks) {
    std::vector<float> out;
    const int voice = pool.take();
    for (int b = from; b < from + blocks; ++b) {
      float spectrum[2][Head::kStride] = {}, left[kBlock], right[kBlock];
      pool.begin();
      pool.add(*fft, *head, voice, in.data() + b * kBlock, 3);
      pool.finish(*fft, spectrum, left, right);
      out.insert(out.end(), left, left + kBlock);
    }
    return out;
  };
  auto whole = std::make_unique<VoicePool>();
  const std::vector<float> all = play(*whole, 0, kLead + kSilence + kAfter);
  expect(whole->skipped() >= kSilence - 4, "silent blocks are left out");

  const auto peak = [&](int from, int to) {
    float p = 0;
    for (int i = from * kBlock; i < to * kBlock; ++i) p = std::max(p, std::fabs(all[size_t(i)]));
    return p;
  };
  expect(peak(kLead, kLead + 1) > 0, "the tail still comes out");
  expect(peak(kLead + 4, kLead + kSilence) < 1e-6f, "and then there is nothing");

  auto fresh = std::make_unique<VoicePool>();
  const std::vector<float> again = play(*fresh, kLead + kSilence, kAfter);
  bool same = true;
  for (size_t i = 0; i < again.size(); ++i) same = same && again[i] == all[size_t((kLead + kSilence)) * kBlock + i];
  expect(same, "sounding again it is sample for sample a new voice");
  return result();
}
