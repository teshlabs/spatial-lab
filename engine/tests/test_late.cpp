// The room tail split between the engine and a late room fed from its bus, as playback splits it
// between two threads: the same sound as the engine convolving all of it, which is what export does.
#include <algorithm>
#include <memory>
#include <vector>
#include "../engine.h"
#include "check.h"
#include "filters.h"

static const Filters filters;
static const HeadData head("D1");

static std::unique_ptr<Engine> makeEngine(bool shortTail) {
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  e->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
  e->setShortTail(shortTail);
  SourceParams p;
  p.mode = Mode::Room;
  p.azimuth = 1.1f;
  p.elevation = 0.3f;
  p.distance = 2;
  e->setSource(0, 1, p);
  return e;
}

// The loudest difference between the two, against the loudest sample, in dB.
static double compare(bool shortTail) {
  auto whole = makeEngine(shortTail);
  auto split = makeEngine(shortTail);
  split->setLate(true);
  auto room = std::make_unique<LateRoom>(Engine::kAmbientTaps - Engine::kTailLead);
  std::vector<float> tail(Engine::kAmbientTaps);
  for (int ear = 0; ear < 2; ++ear) {
    const float* direct = (ear ? filters.directR : filters.directL).data();
    const float* ambient = (ear ? filters.ambientR : filters.ambientL).data();
    for (int c = 0; c < kField; ++c) {
      Engine::roomTail(direct + c * Engine::kDirectTaps, ambient + c * Engine::kAmbientTaps, tail.data());
      room->setFilter(0, c, ear, tail.data(), Engine::kAmbientTaps - Engine::kTailLead);
      room->setFilter(1, c, ear, tail.data(), Engine::shorten(tail.data()));
    }
  }
  static float input[kField][LateRoom::kBlockSize];
  std::vector<float> late[2];
  Noise noise;
  double worst = 0, loudest = 0;
  for (int n = 0; n < 1000; ++n) {
    // Bursts with gaps longer than the tail, so that going silent and coming back are covered.
    const bool sounding = n % 300 < 60;
    for (int i = 0; i < kBlock; ++i) {
      const float x = sounding ? 0.1f * noise.next() : 0.f;
      whole->input(0, 0)[i] = split->input(0, 0)[i] = x;
      const int at = n * kBlock + i - LateRoom::kStart;
      for (int ear = 0; ear < 2; ++ear) split->late(ear)[i] = at >= 0 ? late[ear][size_t(at)] : 0.f;
    }
    float a[2][kBlock], b[2][kBlock];
    whole->process(a[0], a[1]);
    split->process(b[0], b[1]);
    for (int ear = 0; ear < 2; ++ear)
      for (int i = 0; i < kBlock; ++i) {
        worst = std::max(worst, double(std::fabs(a[ear][i] - b[ear][i])));
        loudest = std::max(loudest, double(std::fabs(a[ear][i])));
      }
    const int part = n % (LateRoom::kBlockSize / kBlock);
    for (int c = 0; c < kField; ++c)
      std::copy_n(split->roomBus() + c * kBlock, kBlock, input[c] + part * kBlock);
    if ((part + 1) * kBlock == LateRoom::kBlockSize) {
      float out[2][LateRoom::kBlockSize];
      room->process(shortTail, input, out[0], out[1]);
      for (int ear = 0; ear < 2; ++ear) late[ear].insert(late[ear].end(), out[ear], out[ear] + LateRoom::kBlockSize);
    }
  }
  return 20 * std::log10(worst / loudest + 1e-30);
}

int main() {
  const double full = compare(false), shorter = compare(true);
  std::printf("      difference: whole tail %.1f dB, short tail %.1f dB\n", full, shorter);
  expect(full < -110, "split between engine and late room, the tail is the same");
  expect(shorter < -110, "and so is the shorter tail");

  // The late part matters: without it the same comparison is far apart.
  auto whole = makeEngine(false);
  auto early = makeEngine(false);
  early->setLate(true);
  Noise noise;
  double missing = 0, level = 0;
  for (int n = 0; n < 400; ++n) {
    for (int i = 0; i < kBlock; ++i)
      whole->input(0, 0)[i] = early->input(0, 0)[i] = n < 60 ? 0.1f * noise.next() : 0.f;
    float a[2][kBlock], b[2][kBlock];
    whole->process(a[0], a[1]);
    early->process(b[0], b[1]);
    if (n >= 64 && n < 90)
      for (int i = 0; i < kBlock; ++i) {
        missing += double(a[0][i] - b[0][i]) * (a[0][i] - b[0][i]);
        level += double(a[0][i]) * a[0][i];
      }
  }
  expect(10 * std::log10(missing / level) > -20, "after a burst, most of what rings on is the late part");
  return result();
}
