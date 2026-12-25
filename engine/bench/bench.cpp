// What the engine costs, as the share of the 2.667 ms a block lasts. Figures from a shared build
// machine compare one change with another; they do not say what a phone will do.
//
// Usage: bench [blocks per scene]
#include <algorithm>
#include <chrono>
#include <memory>
#include <string>
#include <vector>
#include "../engine.h"
#include "../native/workers.h"
#include "../tests/filters.h"

namespace {

using Clock = std::chrono::steady_clock;

struct Scene {
  const char* name;
  int sounds, channels;
  bool moving, inserts, reverb;
  Renderer renderer;
  bool contour = false, danfo = false, lagoon = false, harmattan = false, pushed = false, echoes = false, giving = false, glued = false, suya = false, palmwine = false, gangan = false, owambe = false, keke = false, festac = false, goslow = false, oriki = false;
};

FxSlot slot(Fx type, std::initializer_list<float> p) {
  FxSlot s;
  s.type = int(type);
  std::copy(p.begin(), p.end(), s.p);
  return s;
}

// Eight bands, two of them moving with the level.
FxSlot contourSlot() {
  FxSlot s;
  s.type = int(Fx::Contour);
  for (int i = 0; i < 8; ++i) {
    const bool moves = i >= 6;
    const float band[contour::kBandParams] = {1, 0, 60.f * std::pow(2.f, float(i)), i % 2 ? 4.f : -4.f, 1.4f, 12,
                                              -40, moves ? -8.f : 0.f, 5, 80, 0};
    std::copy(band, band + contour::kBandParams, s.p + i * contour::kBandParams);
  }
  return s;
}

void run(const Scene& scene, const Filters& filters, const HeadData& head, int blocks, Workers& workers) {
  auto engine = std::make_unique<Engine>();
  engine->setHelpers(workers.helpers());
  engine->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  engine->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
  engine->setRenderer(scene.renderer);
  std::vector<FxSlot> slots;
  if (scene.inserts)
    slots = {slot(Fx::Eq, {3, -2, 2, 0, 200, 1, 1000, 0, 4000, 1}), slot(Fx::Compressor, {-30, 4, 0.5f, 1, 2, 3, 6}),
             slot(Fx::Saturator, {12, 1, 0})};
  if (scene.reverb) slots.push_back(slot(Fx::Reverb, {-18}));
  if (scene.contour) slots = {contourSlot()};
  if (scene.danfo) slots = {slot(Fx::Danfo, {24, -10, 100, 200, 0, 1, 90, 0.5f})};
  if (scene.lagoon) slots = {slot(Fx::Lagoon, {70, 8, 0, 0, 1, 0.3f})};
  if (scene.suya) slots = {slot(Fx::Suya, {9, 16, 12, 220, 3200, 0.35f, 0, 0.7f, -3})};
  if (scene.gangan) slots = {slot(Fx::Gangan, {6.8f, -2.8f, 0.5f, 12, 0.3f, 1})};
  if (scene.palmwine) slots = {slot(Fx::Palmwine, {5.5f, 3.5f, 2, 4, 4.5f, 6, 4, 2, 1, 4})};
  for (int i = 0; i < scene.sounds; ++i) engine->setEffects(i, slots.data(), int(slots.size()));
  if (scene.owambe) {
    const FxSlot spread = slot(Fx::Owambe, {14, 45, 81, 126, 171, 20, 120, 0.5f});
    for (int i = 0; i < std::min(8, scene.sounds); ++i) engine->setEffects(i, &spread, 1);
  }
  if (scene.keke) {
    const FxSlot trio = slot(Fx::Keke, {3, 0.8f, 0.5f, 120, 60, 0.25f, 0.5f, 150, 0.5f});
    for (int i = 0; i < std::min(8, scene.sounds); ++i) engine->setEffects(i, &trio, 1);
  }
  if (scene.festac) {
    const FxSlot tape = slot(Fx::Festac, {4, 1, 1.5f, 0.3f, -65, -4, 1, 1});
    for (int i = 0; i < std::min(8, scene.sounds); ++i) engine->setEffects(i, &tape, 1);
  }
  if (scene.oriki) {
    const FxSlot tune = slot(Fx::Oriki, {24, 0.4f, 1, 3, 0.3f, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 4095});
    for (int i = 0; i < std::min(int(Engine::kMaxTunes), scene.sounds); ++i) engine->setEffects(i, &tune, 1);
  }
  if (scene.goslow) {
    const FxSlot slowed = slot(Fx::GoSlow, {0, 1, 0, 2, 0, 1, 3, 4, 0, 1, 0, 0, 1, 3, 4, 2, 12, 0.5f, 0.55f, -24, 40, 1, 2, 3000});
    for (int i = 0; i < std::min(int(Engine::kMaxSlows), scene.sounds); ++i) engine->setEffects(i, &slowed, 1);
  }
  // Eight sounds with sixteen echoes each: 128 echoes for what voices are left, the rest through
  // the field. Drift, dirt and blur on.
  // Four groups held by Third Mainland, halfway to each sound on its own, so both detectors run.
  if (scene.glued)
    for (int i = 0; i < scene.sounds; ++i) {
      const FxSlot glue = slot(Fx::Mainland, {-30, 2, 4, 4, 3, 90, 1, 0.5f, float(i % 4)});
      engine->setEffects(i, &glue, 1);
    }
  // Every sound but the first giving way to it in full.
  const FxSlot give = slot(Fx::GiveWay, {-12, -9, 2000, 40, -60, 200, 40, 350, 0});
  if (scene.giving)
    for (int i = 1; i < scene.sounds; ++i) engine->setEffects(i, &give, 1);
  if (scene.echoes) {
    const FxSlot eko = slot(Fx::Delay, {120, 0.8f, 0.4f, 70, 5000, 16, 150, 0.5f, 0.4f, 6, 1.1f, 6, 0.5f, 0});
    for (int i = 0; i < std::min(8, scene.sounds); ++i) engine->setEffects(i, &eko, 1);
  }
  // Both returns fed by every sound, and the first sound with its own.
  if (scene.harmattan) {
    const float room[harmattan::kParams] = {harmattan::kHall, 20, 30, 0.5f, 0.8f, 0.5f, 0, 360, 0.5f,
                                            1.6f, 3.5f, 2.4f, 2.4f, 1.2f, 1.1f, 1, 0.8f, 0.6f, 0, 4, 7000, 0};
    FxSlot send = slot(Fx::Harmattan, {});
    std::copy(room, room + harmattan::kParams, send.p);
    for (int i = 0; i < scene.sounds; ++i) {
      send.p[harmattan::kParams] = float(i ? 1 + i % 2 : 0);
      send.p[harmattan::kParams + 1] = -18;
      engine->setEffects(i, &send, 1);
    }
    engine->setSpace(0, room, 1);
    engine->setSpace(1, room, 1);
  }

  // The whole mix pushed hard into Last Bus Stop, rounding, with the tone controls up.
  if (scene.pushed) {
    Engine::Master master;
    master.limit.pushDb = 18;
    master.limit.style = LastBusStop::Warm;
    master.width = 1.3f;
    master.lowsDb = 2;
    master.airDb = -2;
    engine->setMaster(master);
  }

  Noise noise;
  std::vector<float> signal(48000);
  for (float& v : signal) v = 0.01f * noise.next();
  std::vector<double> times(static_cast<size_t>(blocks));
  float left[kBlock], right[kBlock];
  for (int b = -200; b < blocks; ++b) {
    for (int i = 0; i < scene.sounds; ++i)
      for (int c = 0; c < scene.channels; ++c)
        std::copy_n(&signal[size_t((b + 200) * kBlock + i * 977 + c * 331) % (48000 - kBlock)], kBlock,
                    engine->input(i, c));
    if (scene.giving) std::copy_n(&signal[size_t((b + 200) * kBlock) % (48000 - kBlock)], kBlock, engine->key(0, 0));
    const auto from = Clock::now();
    for (int i = 0; i < scene.sounds; ++i) {
      SourceParams p;
      p.azimuth = std::remainder(float(i) * 0.7f + (scene.moving ? float(b) * 0.01f : 0.f), 2 * kPi);
      p.elevation = 0.5f * std::sin(float(i));
      p.distance = 1.5f;
      p.width = scene.channels == 2 ? 1.f : 0.f;   // a width would widen a mono sound
      p.mode = Mode::Room;
      engine->setSource(i, scene.channels, p);
    }
    engine->process(left, right);
    if (b >= 0) times[size_t(b)] = std::chrono::duration<double, std::micro>(Clock::now() - from).count();
  }
  double total = 0;
  for (double t : times) total += t;
  std::sort(times.begin(), times.end());
  const double block = 1e6 * kBlock / 48000;
  std::printf("%-40s average %5.1f%%   999 of 1000 under %5.1f%%\n", scene.name, 100 * total / blocks / block,
              100 * times[size_t(double(blocks) * 0.999)] / block);
}

}  // namespace

int main(int argc, char** argv) {
  const int blocks = argc > 1 ? std::stoi(argv[1]) : 4000;
  Workers workers(argc > 2 ? std::stoi(argv[2]) : 0);   // helper threads, as the Android app lends
  const Filters filters;
  const HeadData head("D1");
  const Scene scenes[] = {
      {"64 stereo, room, all moving", 64, 2, true, false, false, Renderer::Heads},
      {"100 stereo, room, all moving", 100, 2, true, false, false, Renderer::Heads},
      {"100 stereo, room, still", 100, 2, false, false, false, Renderer::Heads},
      {"32 mono, room, field renderer", 32, 1, true, false, false, Renderer::Field},
      {"32 mono, room", 32, 1, false, false, false, Renderer::Heads},
      {"32 mono, room, all moving", 32, 1, true, false, false, Renderer::Heads},
      {"48 mono, room, all moving", 48, 1, true, false, false, Renderer::Heads},
      {"48 stereo, room, all moving", 48, 2, true, false, false, Renderer::Heads},
      {"32 mono, inserts and reverb", 32, 1, true, true, true, Renderer::Heads},
      {"32 stereo, inserts and reverb", 32, 2, true, true, true, Renderer::Heads},
      {"32 mono, 8 bands of Contour", 32, 1, false, false, false, Renderer::Heads, true},
      {"32 mono, Danfo at work", 32, 1, false, false, false, Renderer::Heads, false, true},
      {"32 mono, Lagoon at work", 32, 1, false, false, false, Renderer::Heads, false, false, true},
      {"32 mono, three Harmattans", 32, 1, false, false, false, Renderer::Heads, false, false, false, true},
      {"32 mono, hard into Last Bus Stop", 32, 1, false, false, false, Renderer::Heads, false, false, false, false, true},
    {"32 mono, eight with sixteen echoes each", 32, 1, false, false, false, Renderer::Heads,
       false, false, false, false, false, true},
  {"32 mono, 31 giving way to one", 32, 1, false, false, false, Renderer::Heads,
       false, false, false, false, false, false, true},
  {"32 mono, four groups in Third Mainland", 32, 1, false, false, false, Renderer::Heads,
       false, false, false, false, false, false, false, true},
  {"32 mono, all in Suya", 32, 1, false, false, false, Renderer::Heads,
       false, false, false, false, false, false, false, false, true},
  {"32 mono, all in Palmwine", 32, 1, false, false, false, Renderer::Heads,
       false, false, false, false, false, false, false, false, false, true},
  {"32 mono, all in Gangan", 32, 1, false, false, false, Renderer::Heads,
       false, false, false, false, false, false, false, false, false, false, true},
  {"32 mono, 8 of them in Owambe", 32, 1, false, false, false, Renderer::Heads,
       false, false, false, false, false, false, false, false, false, false, false, true},
  {"32 mono, 8 of them in Keke", 32, 1, false, false, false, Renderer::Heads,
       false, false, false, false, false, false, false, false, false, false, false, false, true},
  {"32 mono, 8 of them on Festac", 32, 1, false, false, false, Renderer::Heads,
       false, false, false, false, false, false, false, false, false, false, false, false, false, true},
  {"32 mono, 4 of them in Go Slow", 32, 1, false, false, false, Renderer::Heads,
       false, false, false, false, false, false, false, false, false, false, false, false, false, false, true},
  {"32 mono, 8 of them in Oriki", 32, 1, false, false, false, Renderer::Heads,
       false, false, false, false, false, false, false, false, false, false, false, false, false, false, false, true},
  };
  for (const Scene& scene : scenes) run(scene, filters, head, blocks, workers);
}
