// Listening to some of the speakers, what each speaker's meter reads, and the live loudness
// against the meter that measures renders.
#include <memory>
#include <vector>
#include "check.h"
#include "room_measure.h"

using namespace room_measure;

namespace {

struct Heard {
  double left = 0, right = 0;
  float readings[Engine::kReadings] = {};
};

// A tone placed front left in 7.1.4, heard on virtual speakers.
Heard listen(const HeadData& head, unsigned channels, bool alone, float degrees = 30) {
  static const Filters filters;
  auto engine = std::make_unique<Engine>();
  engine->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  engine->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
  engine->setShortFilters(true);
  engine->setLayout(Layout::Immersive714);
  SourceParams p;
  p.azimuth = degrees * kPi / 180;
  p.mode = Mode::Near;
  p.lockLevel = true;
  engine->setSource(0, 1, p);
  engine->listenTo(channels, alone);
  Heard h;
  float l[kBlock], r[kBlock];
  for (int b = 0; b < 1500; ++b) {
    for (int i = 0; i < kBlock; ++i) engine->input(0, 0)[i] = float(0.2 * std::sin(2 * kPi * 500 * (b * kBlock + i) / 48000.0));
    engine->process(l, r);
    for (int i = 0; b > 200 && i < kBlock; ++i) {
      h.left += double(l[i]) * l[i];
      h.right += double(r[i]) * r[i];
    }
  }
  engine->takeReadings(h.readings);
  return h;
}

}  // namespace

int main() {
  const HeadData head("D1");
  const Heard all = listen(head, ~0u, false);
  // 7.1.4 is L R C LFE Lss Rss Lrs Rrs Ltf Rtf Ltr Rtr: the sound is on the left speaker.
  const float* meter = all.readings + Engine::kSpeakerLevels;
  near("the left speaker's meter reads the tone, dBFS", meter[0], 20 * std::log10(0.2 / std::sqrt(2.0)), 0.5);
  expect(meter[1] < -90 && meter[2] < -90 && meter[11] < -90, "and the others nothing");
  const Heard without = listen(head, ~1u, false);
  expect(without.left < all.left * 1e-3, "with that speaker cut, next to nothing is heard");
  expect(std::fabs(without.readings[Engine::kSpeakerLevels] - meter[0]) < 0.1, "but its meter still reads what it is given");
  const Heard solo = listen(head, 1u, true);
  expect(solo.left > all.left * 0.5 && solo.left < all.left * 1.5, "alone, it is what was heard, less the room");
  const Heard other = listen(head, 2u, true);
  expect(other.left < all.left * 1e-3, "another alone says nothing");

  near("front left folds to stereo as it is, dB", all.readings[Engine::kFold], 0, 0.1);
  // At the back, between the two rear speakers, each side gets one of them, 3 dB down.
  near("behind, it loses", listen(head, ~0u, false, 180).readings[Engine::kFold], -3.01, 0.1);

  // The live integrated level and range against a meter fed the same audio.
  LoudnessMeter live(true), whole;
  float l[kBlock], r[kBlock];
  for (int b = 0; b < 48000 * 40 / kBlock; ++b) {
    // 20 s at -23 LUFS, then 20 s 12 dB down.
    const double level = b * kBlock < 48000 * 20 ? 0.0708 : 0.0178;
    for (int i = 0; i < kBlock; ++i) l[i] = r[i] = float(level * std::sin(2 * kPi * 997 * (b * kBlock + i) / 48000.0));
    live.push(l, r, kBlock);
    whole.push(l, r, kBlock);
  }
  near("integrated while playing, LUFS", live.running(), whole.integrated(), 0.15);
  near("short term at the end, LUFS", live.shortTerm(), -35, 0.2);
  near("loudness range, LU", live.range(), 12, 0.3);
  return result();
}
