// The second room model, measured as it reaches two ears: each octave's decay, the clarity
// against Barron's revised theory or the source recording, and how alike the two ears are in the
// tail against what the head hears in a diffuse field.
#include <chrono>
#include <cmath>
#include <cstdio>
#include <string>
#include "check.h"
#include "room_measure.h"

using namespace room_measure;

namespace {

struct Room {
  const char* name;
  float space[16];
};

// As app/src/environments.ts gives them to songs of the second model.
const Room kConcertHall = {"concert hall", {18, 22, 11, 12, 14, 4, 2.2f, 2, 1.5f, 1}};
const Room kOrchestra = {"orchestra stage", {13, 11, 10, 10, 9, 2, 2, 1.8f, 1.4f, 1}};
const Room kChurch = {"church", {20, 14, 8, 8, 10, 1.6f, 3, 2.6f, 1.8f, 1}};
const Room kCathedral = {"cathedral", {45, 30, 12, 13, 28, 1.6f, 7, 5.5f, 3, 1}};

// The mean of the three middle octaves, as ISO 3382 quotes clarity.
double middleClarity(const Response& ir) { return (clarity(ir, 500) + clarity(ir, 1000) + clarity(ir, 2000)) / 3; }

std::string label(const char* room, const char* what, double hz) {
  return std::string(room) + " " + what + " " + std::to_string(int(hz)) + " Hz";
}

// Seconds to play two seconds of 32 sounds in a room.
double cost(const HeadData& head, const float* space) {
  static const Filters filters;
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  e->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
  e->setEnvironment(space);
  for (int i = 0; i < 32; ++i) {
    SourceParams p;
    p.azimuth = float(i) * 0.19f;
    p.distance = float(1 + i % 5);
    p.mode = Mode::Room;
    e->setSource(i, 1, p);
  }
  float l[kBlock], r[kBlock];
  const auto start = std::chrono::steady_clock::now();
  for (int block = 0; block < 2 * 48000 / kBlock; ++block) {
    for (int i = 0; i < 32; ++i)
      for (int k = 0; k < kBlock; ++k) e->input(i, 0)[k] = 0.001f * float((k * (i + 3)) % 17 - 8);
    e->process(l, r);
  }
  return std::chrono::duration<double>(std::chrono::steady_clock::now() - start).count();
}

}  // namespace

int main() {
  const HeadData head("D1");

  for (const Room& room : {kConcertHall, kOrchestra, kChurch, kCathedral}) {
    const float distance = 10;
    const Response ir = respond(head, room.space, {20, distance}, room.space[6] * 1.3 + 0.5);
    float asked[rooms::kBands];
    rooms::decays(room.space[6], room.space[7], room.space[8], asked);
    for (int b = 0; b < kBands; ++b)
      near(label(room.name, "decay, share of asked", kCentre[b]).c_str(), decaySeconds(ir, kCentre[b]) / asked[b + 1], 1, 0.1);
    const double volume = double(room.space[0] + room.space[1]) * (room.space[2] + room.space[3]) * (room.space[4] + room.space[5]);
    double theory = 0;
    for (int b = 2; b < 5; ++b) {
      const double t = asked[b + 1];
      const double reverberant = 31200 * t / volume * std::exp(-0.04 * distance / t), late = reverberant * std::exp(-1.11 / t);
      theory += 10 * std::log10((100.0 / (distance * distance) + reverberant - late) / late) / 3;
    }
    near((std::string(room.name) + " C80 against Barron, dB").c_str(), middleClarity(ir), theory, 1);
  }

  // The measured rooms against the recordings they were made from, at the source's distance.
  struct Source {
    const char* name;
    float model, distance;
    const rooms::Measured& of;
  };
  for (const Source& source : {Source{"Jack Lyons hall", 2, 10, rooms::kJackLyons}, Source{"York Minster", 3, 23.69f, rooms::kYorkMinster}}) {
    Room room = kConcertHall;
    room.space[9] = source.model;
    const Response ir = respond(head, room.space, {20, source.distance}, source.of.seconds[4] * 1.1);
    for (int b = 2; b < 5; ++b)
      near(label(source.name, "decay, share of the recording's", kCentre[b]).c_str(), decaySeconds(ir, kCentre[b]) / source.of.seconds[b + 1], 1, 0.1);
    double recorded = 0;
    for (int b = 2; b < 5; ++b) recorded += source.of.clarity[b + 1] / 3;
    near((std::string(source.name) + " C80 against the recording, dB").c_str(), middleClarity(ir), recorded, 1);
  }

  // The tail alone, through each head: the ears are as alike as in a diffuse field.
  for (const char* name : kHeadNames) {
    const HeadData other(name);
    static const Filters filters;
    auto engine = std::make_unique<Engine>();
    engine->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
    engine->setHead(other.directions.data(), other.count, other.taps.data(), other.scale, other.field.data());
    auto tail = std::make_unique<rooms::Tail>();
    float seconds[rooms::kBands];
    rooms::decays(2.2f, 2, 1.5f, seconds);
    tail->design(engine->headShape(), seconds, 10000);
    Response ir;
    float in[kBlock] = {1};
    for (int block = 0; block < 900; ++block) {
      float l[kBlock] = {}, r[kBlock] = {};
      tail->process(in, l, r);
      in[0] = 0;
      ir.l.insert(ir.l.end(), l, l + kBlock);
      ir.r.insert(ir.r.end(), r, r + kBlock);
    }
    const Coherence late = room_measure::tail(ir, 0.1), field = diffuse(other);
    for (int b = 0; b < kBands; ++b) near(label(name, "tail coherence", kCentre[b]).c_str(), late.at(b), field.at(b), 0.1);
  }

  // In a speaker file the tail comes from in front and behind, with nothing of one speaker in
  // another.
  {
    static const Filters filters;
    auto e = std::make_unique<Engine>();
    e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
    e->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
    e->setLayout(Layout::Immersive714);
    e->setFeed(Engine::Feed::Speakers);
    e->setEnvironment(kConcertHall.space);
    SourceParams p;
    p.mode = Mode::Room;
    e->setSource(0, 1, p);
    std::vector<std::vector<float>> out(12);
    float l[kBlock], r[kBlock];
    for (int block = 0; block < 700; ++block) {
      for (int i = 0; i < kBlock; ++i) e->input(0, 0)[i] = block == 0 && i == 0 ? 0.25f : 0.f;
      e->process(l, r);
      for (int c = 0; c < 12; ++c) out[size_t(c)].insert(out[size_t(c)].end(), e->feed(c), e->feed(c) + kBlock);
    }
    std::vector<int> with;
    for (int c = 0; c < 12; ++c) {
      double energy = 0;
      for (size_t i = 24000; i < out[size_t(c)].size(); ++i) energy += double(out[size_t(c)][i]) * out[size_t(c)][i];
      if (energy > 1e-10) with.push_back(c);
    }
    near("speakers the late tail comes from", double(with.size()), 4, 0);
    if (with.size() == 4) {
      double both = 0, one = 0, two = 0;
      for (size_t i = 24000; i < out[0].size(); ++i) {
        const double x = out[size_t(with[0])][i], y = out[size_t(with[1])][i];
        both += x * y, one += x * x, two += y * y;
      }
      near("coherence of the two front tails", both / std::sqrt(one * two), 0, 0.1);
    }
  }

  // The newer car decays as the mean of four measured cars does, each octave by the same measure
  // (CAVEMOVE, Zenodo 17404917, CC BY 4.0). The 250 Hz octave is the one it misses: it rings on.
  {
    const float car[16] = {0.9f, 1.3f, 0.55f, 0.9f, 0.35f, 0.9f, 0.12f, 0.08f, 0.06f, 5};
    const Response ir = respond(head, car, {20, 0.7f}, 1.0);
    const double measured[6] = {0.240, 0.138, 0.094, 0.071, 0.056, 0.054}, centre[6] = {125, 250, 500, 1000, 2000, 4000};
    for (int b = 0; b < 6; ++b) {
      const double t = decaySeconds(ir, centre[b]);
      if (b == 1) expect(t > 0.1 && t < 0.23, "the newer car at 250 Hz is no longer than it was");
      else expect(std::fabs(t - measured[b]) < 0.15 * measured[b], "the newer car decays as real cars do");
    }
  }
  // The car rings as briefly as asked in the middle and is silent after a third of a second.
  {
    const float car[16] = {0.9f, 1.3f, 0.55f, 0.9f, 0.35f, 0.9f, 0.12f, 0.08f, 0.06f, 4};
    const Response ir = respond(head, car, {20, 0.7f}, 1.0);
    expect(decaySeconds(ir, 500) < 0.09, "car decays at 500 Hz within its time");
    expect(decaySeconds(ir, 1000) < 0.09, "car decays at 1 kHz within its time");
    double after = 0;
    for (size_t i = ir.onset + 24000; i < ir.l.size(); ++i) after = std::max(after, double(std::fabs(ir.l[i])));
    expect(after < 1e-6, "car has no tail");
  }
  // The second model's reflections must not cost much more than the first's: a phone plays both.
  float old[16];
  std::copy_n(kConcertHall.space, 16, old);
  old[9] = 0;
  double first = 1e9, second = 1e9;
  for (int run = 0; run < 3; ++run) {
    first = std::min(first, cost(head, old));
    second = std::min(second, cost(head, kConcertHall.space));
  }
  std::printf("cost of 32 sounds: first model %.2f s, second %.2f s\n", first, second);
  expect(second < 1.6 * first, "the second model costs less than 1.6 of the first");
  return result();
}
