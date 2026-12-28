// A sound as a thing in space: facing, muffling, Doppler, and how a head hears it up close,
// against the rigid sphere the correction is taken from.
#include <cmath>
#include <vector>
#include "check.h"
#include "room_measure.h"

using namespace room_measure;

namespace {

struct Heard {
  double left, right;   // RMS of the settled output
  std::vector<float> l;
};

struct Body {
  float facing = 0, opening = 7, muffle = 0;
  bool doppler = false, close = false, set = true;
};

Heard play(const HeadData& head, double hz, float distance, float azimuth, const Body& body, bool impulse = false) {
  static const Filters filters;
  auto e = std::make_unique<Engine>();
  e->setFilters(filters.directL.data(), filters.directR.data(), filters.ambientL.data(), filters.ambientR.data());
  e->setHead(head.directions.data(), head.count, head.taps.data(), head.scale, head.field.data());
  e->setShortFilters(true);   // the direct sound alone
  SourceParams p;
  p.azimuth = azimuth;
  p.distance = distance;
  p.lockLevel = true;
  p.room = 0;   // reflections come from the walls, and are not heard as near
  e->setSource(0, 1, p);
  if (body.set) e->setBody(0, body.facing, body.opening, body.muffle, body.doppler, body.close);
  Heard out{0, 0, {}};
  int counted = 0;
  float l[kBlock], r[kBlock];
  for (int block = 0; block < 375; ++block) {
    for (int k = 0; k < kBlock; ++k) {
      const int n = block * kBlock + k;
      e->input(0, 0)[k] = impulse ? (n == 24000 ? 0.5f : 0.f) : float(0.1 * std::sin(2 * 3.14159265358979 * hz * n / 48000));
    }
    e->process(l, r);
    out.l.insert(out.l.end(), l, l + kBlock);
    if (block < 188) continue;
    for (int k = 0; k < kBlock; ++k) out.left += double(l[k]) * l[k], out.right += double(r[k]) * r[k];
    counted += kBlock;
  }
  out.left = std::sqrt(out.left / counted);
  out.right = std::sqrt(out.right / counted);
  return out;
}

double db(double ratio) { return 20 * std::log10(ratio); }

size_t onset(const std::vector<float>& x) {
  float most = 0;
  for (float v : x) most = std::max(most, std::fabs(v));
  size_t i = 0;
  while (i < x.size() && std::fabs(x[i]) < 0.1f * most) ++i;
  return i;
}

}  // namespace

int main() {
  const HeadData head("D1");
  const float pi = body::kPiF;

  const Heard plain = play(head, 200, 2, 0.5f, {0, 7, 0, false, false, false});
  expect(play(head, 200, 2, 0.5f, {}).l == plain.l, "with nothing asked for, not a sample changes");
  expect(play(head, 200, 2, 0.5f, {0, pi / 2, 0, false, false, true}).l == plain.l, "nor facing the listener, or past a metre");

  near("turned away, level at 200 Hz, dB", db(play(head, 200, 2, 0.5f, {pi, pi / 2, 0, false, false, true}).left / plain.left), -12, 0.3);
  near("muffled, level at 200 Hz, dB", db(play(head, 200, 2, 0.5f, {0, 7, 1, false, false, true}).left / plain.left), -12.6, 0.8);
  const Heard bright = play(head, 6000, 2, 0.5f, {});
  expect(db(play(head, 6000, 2, 0.5f, {0, 7, 1, false, false, true}).left / bright.left) < -30, "muffled, the treble goes further");

  const float away = 3.43f;   // 10 ms of air
  const Heard now = play(head, 0, away, 0.5f, {}, true);
  const Heard late = play(head, 0, away, 0.5f, {0, 7, 0, true, false, true}, true);
  near("Doppler delay at 3.43 m, frames", double(onset(late.l)) - double(onset(now.l)), 480, 1);

  near("the sphere far off at low frequency adds nothing", body::sphere(100, 1.0, 50), 1, 0.02);
  // Hard left and close: what changes between the ears, against the sphere.
  for (const float distance : {0.5f, 0.25f}) {
    for (const double hz : {200.0, 1000.0, 3000.0, 6000.0, 9000.0}) {
      const auto ear = [&](double angle) {
        return body::sphere(distance / body::kHeadRadius, angle, hz) / body::sphere(1 / body::kHeadRadius, angle, hz);
      };
      const Heard off = play(head, hz, distance, pi / 2, {});
      const Heard on = play(head, hz, distance, pi / 2, {0, 7, 0, false, true, true});
      const std::string what = "close to the left ear at " + std::to_string(int(distance * 100)) + " cm, " +
                               std::to_string(int(hz)) + " Hz: change between the ears, dB";
      near(what.c_str(), db(on.left / on.right) - db(off.left / off.right), db(ear(0) / ear(pi)), 1.0);
    }
  }
  return result();
}
