// Standard mode in the engine: a sound placed in the room box plays in the speakers the Cartesian
// panner gives it, at a level that does not change with where it is, and an object of an ADM
// feed says where it was put.
#include <cmath>
#include <memory>
#include "../engine.h"
#include "check.h"

namespace {

// Each channel of 7.1.4's level for a steady tone, against the tone's own.
struct Heard {
  double level[12] = {};
  float where[6] = {};
};

// The sound is at (front, left, up) in metres.
Heard play(Engine::Feed feed, int channels, float width, float front, float left, float up, float size, float snap, int zones) {
  auto engine = std::make_unique<Engine>();
  engine->setLayout(Layout::Immersive714);
  SourceParams p;
  p.mode = Mode::Near;
  p.room = 0;
  p.width = width;
  p.azimuth = std::atan2(left, front);
  p.elevation = std::atan2(up, std::hypot(front, left));
  p.distance = std::sqrt(front * front + left * left + up * up);
  engine->setSource(0, channels, p);
  engine->setBox(0, true, size, snap, zones);
  engine->setFeed(feed);
  Heard out;
  double in = 0;
  for (int block = 0; block < 60; ++block) {
    float l[kBlock], r[kBlock];
    for (int c = 0; c < channels; ++c)
      for (int i = 0; i < kBlock; ++i) engine->input(0, c)[i] = c == 0 ? 0.1f : 0.f;
    engine->process(l, r);
    if (block < 40) continue;   // the filters that open the sound are done by then
    for (int i = 0; i < kBlock; ++i) {
      in += 0.01;
      for (int c = 0; c < 12; ++c) out.level[c] += double(engine->feed(c)[i]) * engine->feed(c)[i];
    }
  }
  for (double& v : out.level) v = std::sqrt(v / in);
  std::copy_n(engine->objectPlace(0, 0), 6, out.where);
  return out;
}

}  // namespace

int main() {
  // 7.1.4's channels: L R C LFE Lrs Rrs Lss Rss Ltf Rtf Ltr Rtr.
  SpeakerPanner panner;
  float share[SpeakerPanner::kSpeakers];
  const SpeakerPanner::Set& set = SpeakerPanner::set(Layout::Immersive714);
  const float places[][3] = {{0.5f, 0.3f, 0.2f}, {-0.2f, -0.7f, 0.6f}, {0.1f, 0.05f, 0}, {3, -2, 1}};
  for (const auto& at : places) {
    const Heard heard = play(Engine::Feed::Speakers, 1, 0, at[0], at[1], at[2], 0, -1, 0);
    panner.room(Layout::Immersive714, allocentric::fromMetres(at[0], at[1], at[2]), 0, -1, 0, share);
    double worst = 0, power = 0;
    for (int c = 0; c < 12; ++c) {
      const double want = set.point[c] < 0 ? 0 : share[set.point[c]];
      worst = std::max(worst, std::fabs(heard.level[c] - want));
      power += heard.level[c] * heard.level[c];
    }
    near("each speaker has the panner's share", worst, 0, 0.01);
    near("the whole level is the sound's, however far it is", power, 1, 0.02);
  }

  // The left speaker's direction, a metre off, is the front left corner of the room.
  const Heard corner = play(Engine::Feed::Speakers, 1, 0, std::cos(30 * kPi / 180), std::sin(30 * kPi / 180), 0, 0, -1, 0);
  near("a sound in the left speaker's direction is in it alone", corner.level[0], 1, 0.01);

  const Heard sides = play(Engine::Feed::Speakers, 2, 60 * kPi / 180, 1, 0, 0, 0, -1, 0);
  expect(sides.level[0] > 10 * sides.level[1] && sides.level[2] > 0.1, "the left of a stereo sound stands to the left");

  const Heard sized = play(Engine::Feed::Speakers, 1, 0, 0, 0, 0, 1, -1, 0);
  int sounding = 0;
  for (int c = 0; c < 12; ++c) sounding += sized.level[c] > 0.05;
  expect(sounding == 11, "a sound the size of the room is in every speaker");

  const Heard snapped = play(Engine::Feed::Speakers, 1, 0, 0.3f, 0.6f, 0, 0, 4, 0);
  near("snap gives the nearest speaker all of it", snapped.level[6], 1, 0.01);

  const Heard front = play(Engine::Feed::Speakers, 1, 0, -0.9f, 0.3f, 0, 0, -1, SpeakerPanner::kNoBack);
  near("with the back shut out, nothing comes from the rear speakers", front.level[4] + front.level[5], 0, 1e-6);

  const Heard object = play(Engine::Feed::Objects, 1, 0, 0.3f, 0.2f, 0.1f, 0, -1, 0);
  const allocentric::Position want = allocentric::fromMetres(0.3f, 0.2f, 0.1f);
  near("the object says it was placed in the room", object.where[2], 1, 0);
  near("its X is to the right", object.where[3], want.x, 1e-3);
  near("its Y is to the front", object.where[4], want.y, 1e-3);
  near("its Z is up", object.where[5], want.z, 1e-3);
  return result();
}
