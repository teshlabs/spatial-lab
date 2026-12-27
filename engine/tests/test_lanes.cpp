// A block mixed on four threads against the same block mixed on one.
#include <algorithm>
#include <memory>
#include <vector>
#include "../native/workers.h"
#include "check.h"
#include "filters.h"
#include "host.h"

namespace {

FxSlot slot(Fx type, std::initializer_list<float> p) {
  FxSlot s;
  s.type = int(type);
  s.on = 1;
  std::copy(p.begin(), p.end(), s.p);
  return s;
}

std::unique_ptr<Engine> make(const Filters& filters, const HeadData& head, Layout layout, bool environment) {
  auto engine = std::make_unique<Engine>();
  engine->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  engine->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
  engine->setRenderer(Renderer::Heads);
  engine->setLayout(layout);
  if (environment) {
    const float p[Engine::kEnvironment] = {3, 3, 2.5f, 2.5f, 2, 1.2f, 0.5f, 0.45f, 0.35f};
    engine->setEnvironment(p);
  }
  // Stems with inserts and sends, some with what has to stay on one thread: echoes, and
  // stepping aside for another.
  for (int i = 0; i < 40; ++i) {
    std::vector<FxSlot> slots;
    if (i % 3 == 0) slots.push_back(slot(Fx::Eq, {3, -2, 2, 0, 200, 1, 1000, 0, 4000, 1}));
    if (i % 4 == 0) slots.push_back(slot(Fx::Compressor, {-30, 4, 0.5f, 1, 2, 3, 6}));
    if (i % 2 == 0) slots.push_back(slot(Fx::Reverb, {-18}));
    if (i % 13 == 5) slots.push_back(slot(Fx::Delay, {120, 0.6f, 0.4f, 70, 5000, 4, 150, 0.2f, 0.2f, 6, 1.1f, 0, 0, 0}));
    if (i % 11 == 7) slots.push_back(slot(Fx::GiveWay, {-12, -9, 2000, 40, -60, 200, 40, 350, 0}));
    if (i == 9) slots.push_back(slot(Fx::Owambe, {14, 45, 81, 126, 171, 20, 120, 0.5f}));
    if (i == 10) slots.push_back(slot(Fx::Keke, {3, 0.8f, 0.5f, 120, 60, 0.25f, 0.5f, 150, 0.5f}));
    engine->setEffects(i, slots.data(), int(slots.size()));
  }
  return engine;
}

// The largest difference and the loudest sample over two seconds of moving sounds.
void compare(const char* what, const Filters& filters, const HeadData& head, Layout layout, bool environment) {
  Workers workers(3);
  auto one = make(filters, head, layout, environment), four = make(filters, head, layout, environment);
  four->setHelpers(workers.helpers());
  Noise noise;
  std::vector<float> signal(48000);
  for (float& v : signal) v = 0.02f * noise.next();
  float most = 0, loudest = 0;
  float a[2][kBlock], b[2][kBlock];
  for (int block = 0; block < 750; ++block) {
    for (Engine* e : {one.get(), four.get()})
      for (int i = 0; i < 40; ++i) {
        const int channels = i % 2 ? 2 : 1;
        SourceParams p;
        p.azimuth = std::remainder(float(i) * 0.7f + float(block) * 0.01f, 2 * kPi);
        p.elevation = 0.5f * std::sin(float(i));
        p.distance = 1.5f + float(i % 5);
        p.width = 1;
        p.mode = Mode(i % 4);
        e->setSource(i, channels, p);
        for (int c = 0; c < channels; ++c)
          std::copy_n(&signal[size_t(block * kBlock + i * 977 + c * 331) % (48000 - kBlock)], kBlock, e->input(i, c));
      }
    one->process(a[0], a[1]);
    four->process(b[0], b[1]);
    for (int ear = 0; ear < 2; ++ear)
      for (int i = 0; i < kBlock; ++i) {
        most = std::max(most, std::fabs(a[ear][i] - b[ear][i]));
        loudest = std::max(loudest, std::fabs(a[ear][i]));
      }
  }
  expect(loudest > 0.01f, what);
  // Sums taken in another order differ by rounding alone, far below a step of 24 bits.
  near("  difference between one thread and four, against the loudest sample", most / loudest, 0, 2e-6);
}

// Linux may wake a sleeping thread though nobody woke it. Before there was ever a job, that must
// give no helper anything to do: it once let a second one call a job that did not exist.
void spuriousWakes() {
  for (int round = 0; round < 50; ++round) {
    Workers workers(3);
    for (int i = 0; i < 20; ++i) {
      std::this_thread::sleep_for(std::chrono::microseconds(300));
      workers.wakeForNothing();
    }
  }
  expect(true, "helpers woken for nothing leave nothing behind");
}

}  // namespace

int main() {
  spuriousWakes();
  const Filters filters;
  const HeadData head("D1");
  compare("sounds mix on the measured room", filters, head, Layout::Free, false);
  compare("in an environment", filters, head, Layout::Free, true);
  compare("through speakers", filters, head, Layout::Surround71, false);
  return result();
}
