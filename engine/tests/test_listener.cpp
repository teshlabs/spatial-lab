// A turned head: the room stays put. Turning toward a sound is the same as the sound coming
// round to the front, for its own voice and for what goes through the field.
#include <cmath>
#include <memory>
#include <vector>
#include "check.h"
#include "room_measure.h"
#include "space/listener.h"

using namespace room_measure;

namespace {

std::vector<float> play(const HeadData& head, float azimuth, float yaw, Layout layout) {
  static const Filters filters;
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  e->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
  e->setShortFilters(true);
  e->setLayout(layout);
  SourceParams p;
  p.azimuth = azimuth;
  p.lockLevel = true;
  p.room = 0;
  e->setSource(0, 1, p);
  e->setListener(yaw, 0, 0);
  std::vector<float> out;
  float l[kBlock], r[kBlock];
  Noise noise;
  for (int b = 0; b < 200; ++b) {
    for (int i = 0; i < kBlock; ++i) e->input(0, 0)[i] = 0.1f * noise.next();
    e->process(l, r);
    if (b < 100) continue;
    out.insert(out.end(), l, l + kBlock);
    out.insert(out.end(), r, r + kBlock);
  }
  return out;
}

// How far apart two runs are, against how loud the second is, in dB.
double apart(const std::vector<float>& a, const std::vector<float>& b) {
  double diff = 0, level = 0;
  for (size_t i = 0; i < a.size(); ++i) {
    diff += double(a[i] - b[i]) * (a[i] - b[i]);
    level += double(b[i]) * b[i];
  }
  return 10 * std::log10(diff / level + 1e-20);
}

}  // namespace

int main() {
  const float quarter = kPi / 2;
  float x = 1, y = 0, z = 0;
  Listener{quarter, 0, 0}.seen(x, y, z);
  expect(std::fabs(y + 1) < 1e-5f, "turned left, what was ahead is on the right");
  x = 1, y = 0, z = 0;
  Listener{0, quarter, 0}.seen(x, y, z);
  expect(std::fabs(z + 1) < 1e-5f, "looking up, what was ahead is below");
  x = 0, y = 0, z = 1;
  Listener{0, 0, quarter}.seen(x, y, z);
  expect(std::fabs(y - 1) < 1e-5f, "right ear down, what was overhead is on the left");

  float field[16][kBlock] = {}, g[16], want[16];
  encode3(1.1f, 0.4f, g);
  for (int h = 0; h < 16; ++h)
    for (float& v : field[h]) v = g[h];
  Listener::turnField(field, 0.7f, 0.7f);
  encode3(1.1f - 0.7f, 0.4f, want);
  double worst = 0;
  for (int h = 0; h < 16; ++h) worst = std::max(worst, std::fabs(double(field[h][5]) - want[h]));
  near("a turned field is the field of the sound come round", worst, 0, 1e-5);

  const HeadData head("D1");
  const float left = 60 * kPi / 180;
  for (const Layout layout : {Layout::Free, Layout::Immersive714}) {
    const bool speakers = layout != Layout::Free;
    const auto ahead = play(head, left, 0, layout), turned = play(head, left, left, layout);
    const auto front = play(head, 0, 0, layout);
    expect(apart(turned, ahead) > -10, "turning the head changes what is heard");
    // With speakers the sound still comes from the same speakers, now heard from another side.
    if (!speakers) near("turned to face a sound, it is heard from ahead, dB apart", std::max(apart(turned, front), -60.0), -60, 1);
    else expect(apart(turned, play(head, left, 0.01f, layout)) > -10, "and the speakers stay where they are in the room");
  }
  return result();
}
