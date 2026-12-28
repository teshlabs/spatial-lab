// What goes to real loudspeakers: delay, level and tone for each, the pink noise that names one,
// the shared ceiling, and the live feed against the same mix on virtual speakers.
#include <cmath>
#include <memory>
#include <vector>
#include "check.h"
#include "room_measure.h"
#include "space/speaker_out.h"

using namespace room_measure;

namespace {

constexpr int kFrames = 128;
using Block = float[SpeakerOut::kChannels][kFrames];

double toneLevel(SpeakerOut& out, int channel, double hz, double level = 0.1) {
  static Block b;
  double sum = 0;
  for (int k = 0; k < 200; ++k) {
    for (auto& c : b)
      for (float& v : c) v = 0;
    for (int i = 0; i < kFrames; ++i) b[channel][i] = float(level * std::sin(2 * 3.14159265358979 * hz * (k * kFrames + i) / 48000));
    out.process(b, 12);
    if (k >= 100)
      for (int i = 0; i < kFrames; ++i) sum += double(b[channel][i]) * b[channel][i];
  }
  return 20 * std::log10(std::sqrt(sum / (100 * kFrames)) / (level / std::sqrt(2.0)));
}

}  // namespace

int main() {
  {
    auto out = std::make_unique<SpeakerOut>();
    out->set(0, {2.f, 0, 0, 0, 0});
    static Block b;
    for (auto& c : b)
      for (float& v : c) v = 0;
    b[0][0] = b[1][0] = 0.5f;
    out->process(b, 2);
    expect(b[1][0] == 0.5f && b[0][96] == 0.5f && b[0][0] == 0, "2 ms is 96 samples, on that speaker alone");
    out->set(0, {0, -6, 0, 0, 0});
    near("level, dB", toneLevel(*out, 0, 1000), -6, 0.05);
    out->set(0, {0, 0, 6, 0, 0});
    near("low shelf at 30 Hz, dB", toneLevel(*out, 0, 30), 6, 0.3);
    near("and at 4 kHz", toneLevel(*out, 0, 4000), 0, 0.1);
    out->set(0, {0, 0, 0, -4, 0});
    near("the middle bell at 1 kHz, dB", toneLevel(*out, 0, 1000), -4, 0.1);
    out->set(0, {0, 0, 0, 0, 5});
    near("high shelf at 18 kHz, dB", toneLevel(*out, 0, 18000), 5, 0.3);
    near("and at 200 Hz", toneLevel(*out, 0, 200), 0, 0.1);
    out->set(0, {});
    out->check(3);
    double sum[2] = {};
    for (int k = 0; k < 750; ++k) {
      for (auto& c : b)
        for (float& v : c) v = 0.3f;
      out->process(b, 12);
      for (int i = 0; i < kFrames; ++i) sum[0] += double(b[3][i]) * b[3][i], sum[1] += k < 50 ? 0 : std::fabs(b[0][i]);
    }
    near("pink noise on the speaker being checked, dBFS", 10 * std::log10(sum[0] / (750 * kFrames)), -18, 0.6);
    expect(sum[1] < 1e-4, "and nothing on the others");   // once the filters have rung out
    out->check(-1);
    for (auto& c : b)
      for (float& v : c) v = 0;
    b[0][5] = 2.f;
    b[1][5] = 1.f;
    out->process(b, 2);
    expect(std::fabs(b[0][5] - 0.891f) < 1e-3f && std::fabs(b[1][5] - 0.4455f) < 1e-3f, "the ceiling holds them all by the same");
  }

  // A sound front left of a 7.1.4 room comes out of the left channel of the live feed.
  const HeadData head("D1");
  static const Filters filters;
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  e->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
  e->setLayout(Layout::Immersive714);
  e->setLiveSpeakers(true);
  SourceParams p;
  p.azimuth = 30 * kPi / 180;
  p.lockLevel = true;
  p.room = 0;
  e->setSource(0, 1, p);
  double feed[12] = {}, fold[2] = {};
  float l[kBlock], r[kBlock];
  for (int b = 0; b < 400; ++b) {
    for (int i = 0; i < kBlock; ++i) e->input(0, 0)[i] = float(0.2 * std::sin(2 * 3.14159265358979 * 500 * (b * kBlock + i) / 48000));
    e->process(l, r);
    if (b < 100) continue;
    for (int c = 0; c < 12; ++c)
      for (int i = 0; i < kBlock; ++i) feed[c] += double(e->feed(c)[i]) * e->feed(c)[i];
    for (int i = 0; i < kBlock; ++i) fold[0] += double(l[i]) * l[i], fold[1] += double(r[i]) * r[i];
  }
  const double rms = std::sqrt(feed[0] / (300 * kBlock));
  near("the left channel has the tone, dBFS", 20 * std::log10(rms), 20 * std::log10(0.2 / std::sqrt(2.0)), 0.5);
  expect(feed[1] < feed[0] * 1e-6 && feed[2] < feed[0] * 1e-6, "and its neighbours do not");
  expect(fold[0] > fold[1] * 100, "the meters' fold is on the left");
  float readings[Engine::kReadings];
  e->takeReadings(readings);
  expect(readings[Engine::kSpeakerLevels] > -20 && readings[Engine::kSpeakerLevels + 1] < -90, "the speaker meters follow the feed");
  return result();
}
