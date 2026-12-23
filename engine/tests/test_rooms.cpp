// Harmattan in the engine: as a return and as one sound's own, its reflections from the box round
// each sound, and what it leaves alone.
#include <algorithm>
#include <memory>
#include <new>
#include <vector>
#include "../engine.h"
#include "check.h"
#include "filters.h"
#include "host.h"

static long allocations = 0;
void* operator new(std::size_t n) {
  ++allocations;
  if (void* p = std::malloc(n ? n : 1)) return p;
  throw std::bad_alloc();
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, std::size_t) noexcept { std::free(p); }

static const Filters filters;

namespace {

using harmattan::kParams;

struct Room {
  float p[kParams] = {harmattan::kHall, 0, 30, 0.5f, 0.8f, 0, 0, 360, 1, 2, 2, 2, 2, 1, 1, 1, 1, 1, 0, 3, 20000, 0};
};

// A sound's Harmattan effect: its own when `where` is 0, else a send to return `where`.
FxSlot send(const Room& room, int where, float sendDb = 0) {
  FxSlot slot;
  slot.type = int(Fx::Harmattan);
  std::copy(room.p, room.p + kParams, slot.p);
  slot.p[kParams] = float(where);
  slot.p[kParams + 1] = sendDb;
  return slot;
}

std::unique_ptr<Engine> engine() {
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  const HeadData head("D1");
  e->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
  return e;
}

struct Ears {
  std::vector<float> l, r;
};

// Plays one mono sound, zero after its end, for `length` samples.
Ears play(Engine& e, const std::vector<float>& x, int length, long* made = nullptr) {
  Ears out;
  out.l.reserve(size_t(length) + kBlock);
  out.r.reserve(size_t(length) + kBlock);
  float l[kBlock], r[kBlock];
  int fed = 0;
  const long before = allocations;
  for (int at = 0; at < length; at += kBlock) {
    feed(e, 0, 1, at, fed, [&](int, int i) { return i < int(x.size()) ? x[size_t(i)] : 0.f; });
    e.process(l, r);
    out.l.insert(out.l.end(), l, l + kBlock);
    out.r.insert(out.r.end(), r, r + kBlock);
  }
  if (made) *made = allocations - before;
  return out;
}

SourceParams placed(float azimuthDeg, float distance, Mode mode = Mode::Dry) {
  SourceParams p;
  p.azimuth = azimuthDeg * kPi / 180;
  p.distance = distance;
  p.mode = mode;
  return p;
}

std::vector<float> burst(int n) {
  Noise noise;
  std::vector<float> x(static_cast<size_t>(n));
  for (float& v : x) v = 0.2f * noise.next();
  return x;
}

double energy(const std::vector<float>& x, int from, int to) {
  double sum = 0;
  for (int i = from; i < to && i < int(x.size()); ++i) sum += double(x[size_t(i)]) * x[size_t(i)];
  return sum;
}

double furthest(const Ears& a, const Ears& b) {
  double worst = 0;
  for (size_t i = 0; i < a.l.size(); ++i)
    worst = std::max({worst, double(std::fabs(a.l[i] - b.l[i])), double(std::fabs(a.r[i] - b.r[i]))});
  return worst;
}

// What the effect adds to a sound that is otherwise the same.
Ears added(Engine& e, const std::vector<float>& x, const FxSlot& slot, int length) {
  e.reset();
  e.setEffects(0, nullptr, 0);
  const Ears dry = play(e, x, length);
  e.reset();
  e.setEffects(0, &slot, 1);
  Ears with = play(e, x, length);
  for (size_t i = 0; i < with.l.size(); ++i) {
    with.l[i] -= dry.l[i];
    with.r[i] -= dry.r[i];
  }
  return with;
}

void reflections() {
  auto e = engine();
  Room room;
  room.p[harmattan::kEarly] = 0;   // reflections alone
  e->setSpace(0, room.p, 1);
  // Eight metres to the left in a hall whose side walls are 10.5 m off: the near wall's
  // reflection comes from the left, 14.6 ms after the sound.
  e->setSource(0, 1, placed(90, 8));
  const Ears first = added(*e, {0.5f}, send(room, 1), 9600);
  int start = 0;
  while (start < int(first.l.size()) && std::fabs(first.l[size_t(start)]) < 2e-4f) ++start;
  const int after = start - Engine::latency();
  std::printf("  first reflection after %.1f ms\n", after / 48.0);
  expect(after >= 690 && after <= 730, "the nearest wall answers when its distance says");
  const double left = energy(first.l, start, start + 200), right = energy(first.r, start, start + 200);
  std::printf("  left over right %.1f dB\n", 10 * std::log10(left / right));
  expect(left > 2 * right, "and from its own side");
}

void returns() {
  auto e = engine();
  Room room;
  e->setSource(0, 1, placed(30, 2));
  e->setSpace(0, room.p, 1);
  const Ears tail = added(*e, burst(4800), send(room, 1), 48000);
  const double late = energy(tail.l, 24000, 48000) + energy(tail.r, 24000, 48000);
  expect(late > 1e-6, "a return rings on after the sound");

  e->setSpace(0, room.p, 0);
  const Ears muted = added(*e, burst(4800), send(room, 1), 24000);
  expect(energy(muted.l, 0, 24000) < 1e-20, "a muted return is silent");

  e->setSpace(0, room.p, 1);
  const Ears elsewhere = added(*e, burst(4800), send(room, 2), 24000);
  expect(energy(elsewhere.l, 0, 24000) < 1e-20, "sending to a return that is not there does nothing");

  const Ears quiet = added(*e, burst(4800), send(room, 1, -12), 48000);
  const Ears loud = added(*e, burst(4800), send(room, 1), 48000);
  near("the send level, dB", 10 * std::log10(energy(quiet.l, 9600, 48000) / energy(loud.l, 9600, 48000)), -12, 0.1);

  e->removeSpace(0);
  const Ears gone = added(*e, burst(4800), send(room, 1), 24000);
  expect(energy(gone.l, 0, 24000) < 1e-20, "a return that is taken away is silent");
}

void own() {
  auto e = engine();
  Room room;
  room.p[harmattan::kBlend] = 0;
  e->setSource(0, 1, placed(30, 2, Mode::Room));
  const Ears none = added(*e, burst(4800), send(room, 0), 24000);
  expect(furthest(none, Ears{std::vector<float>(none.l.size()), std::vector<float>(none.l.size())}) < 1e-12,
         "at blend 0 a sound is as it was without it");

  room.p[harmattan::kBlend] = 1;
  e->setSource(0, 1, placed(30, 2));
  e->reset();
  const FxSlot slot = send(room, 0);
  e->setEffects(0, &slot, 1);
  long made = 0;
  const Ears wet = play(*e, burst(4800), 48000, &made);
  expect(made == 0, "nothing is allocated while it plays");
  const double before = energy(wet.l, 0, 600), after = energy(wet.l, 24000, 48000);
  expect(before < 1e-9 && after > 1e-6, "at blend 1 only the reverb is heard");
}

void loaded() {
  auto e = engine();
  Room room;
  e->setSource(0, 1, placed(0, 2));
  e->setSpace(0, room.p, 1);
  // A tenth of a second of one side only, on the left.
  LoadedRoom& into = e->room(0);
  const int parts = into.begin(4800, 2);
  for (int part = 0; part < parts; ++part) {
    float* to = into.staging();
    for (int i = 0; i < LoadedRoom::partLength(part); ++i) {
      to[i] = i % 7 ? 0.f : 0.05f;
      to[LoadedRoom::kChunk + i] = 0;
    }
    into.take(part);
  }
  float levels[Engine::kLevels];
  e->takeLevels(levels);
  long made = 0;
  e->reset();
  const FxSlot slot = send(room, 1);
  e->setEffects(0, &slot, 1);
  const Ears wet = play(*e, burst(2400), 24000, &made);
  e->takeLevels(levels);
  expect(made == 0, "nothing is allocated while a loaded room plays");
  expect(levels[Engine::kMaxSources + 1] > 0.001f, "the return's meter shows a loaded room");
  e->reset();
  e->setEffects(0, nullptr, 0);
  const Ears dry = play(*e, burst(2400), 24000);
  std::vector<float> l = wet.l, r = wet.r;
  for (size_t i = 0; i < l.size(); ++i) l[i] -= dry.l[i], r[i] -= dry.r[i];
  expect(energy(l, 0, 12000) > 2 * energy(r, 0, 12000), "a response on the left is heard on the left");
}

}  // namespace

int main() {
  loaded();
  reflections();
  returns();
  own();
  return result();
}
