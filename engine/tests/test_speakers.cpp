// The speaker decoder keeps a sound where it was, and the engine's feeds put a placed sound, a
// dry one and an object where they belong.
#include <memory>
#include "../engine.h"
#include "check.h"
#include "host.h"

int main() {
  SpeakerPanner panner;
  const speakers::Decoder decoder(panner);
  // Where each channel is, in radians.
  const float az[12] = {30, -30, 0, 0, 90, -90, 135, -135, 45, -45, 135, -135};
  const float el[12] = {0, 0, 0, 0, 0, 0, 0, 0, 45, 45, 45, 45};
  double mean = 0;
  int count = 0;
  for (float a : {0.f, 40.f, 90.f, 160.f, -75.f, -130.f})
    for (float e : {0.f, 30.f}) {
      float g[16];
      encode3(a * kPi / 180, e * kPi / 180, g);
      double v[3] = {}, power = 0;
      for (int c = 0; c < 12; ++c) {
        double s = 0;
        for (int h = 0; h < 16; ++h) s += decoder.at(c, h) * g[h];
        power += s * s;
        v[0] += s * s * std::cos(az[c] * kPi / 180) * std::cos(el[c] * kPi / 180);
        v[1] += s * s * std::sin(az[c] * kPi / 180) * std::cos(el[c] * kPi / 180);
        v[2] += s * s * std::sin(el[c] * kPi / 180);
      }
      // The energy points within 20 degrees of the way the sound came.
      const double want[3] = {std::cos(a * kPi / 180) * std::cos(e * kPi / 180),
                              std::sin(a * kPi / 180) * std::cos(e * kPi / 180), std::sin(e * kPi / 180)};
      const double dot = (v[0] * want[0] + v[1] * want[1] + v[2] * want[2]) /
                         std::sqrt(v[0] * v[0] + v[1] * v[1] + v[2] * v[2]);
      expect(dot > std::cos(20 * kPi / 180), "the energy points where the sound came from");
      mean += power;
      ++count;
    }
  near("power over directions, dB", 10 * std::log10(mean / count), 0, 1.5);

  // A sound to the left, rendered as a feed: into the left speakers, or out of the bed as an object.
  double whole = 0;
  for (auto kind : {Engine::Feed::Speakers, Engine::Feed::Objects}) {
    auto engine = std::make_unique<Engine>();
    SourceParams p;
    p.azimuth = 90 * kPi / 180;
    p.mode = Mode::Near;
    p.room = 0;
    engine->setSource(0, 1, p);
    engine->setFeed(kind);
    Noise noise;
    double channel[12] = {}, object = 0;
    for (int block = 0; block < 100; ++block) {
      float left[kBlock], right[kBlock];
      for (int i = 0; i < kBlock; ++i) engine->input(0, 0)[i] = 0.1f * noise.next();
      engine->process(left, right);
      for (int i = 0; i < kBlock; ++i) {
        for (int c = 0; c < 12; ++c) channel[c] += double(engine->feed(c)[i]) * engine->feed(c)[i];
        object += double(engine->object(0, 0)[i]) * engine->object(0, 0)[i];
      }
    }
    double leftSide = channel[0] + channel[4] + channel[6] + channel[8] + channel[10];
    double rightSide = channel[1] + channel[5] + channel[7] + channel[9] + channel[11];
    expect(channel[speakers::kLfe] == 0, "nothing goes to the low channel");
    if (kind == Engine::Feed::Speakers) {
      whole = leftSide + rightSide;
      expect(channel[4] > 10 * rightSide, "left is in the left side speaker");
      expect(leftSide > 10 * rightSide, "and hardly on the right");
    } else {
      expect(object > 0.1, "the object carries the sound");
      expect(object > 0.1, "the object carries the sound");
      // Reflections stay in the bed; the direct sound is in one or the other, not both.
      near("bed and object against the speaker mix", (leftSide + rightSide + object) / whole, 1, 0.1);
      near("object azimuth", engine->objectPlace(0, 0)[0], 90, 1e-3);
    }
  }
  return result();
}
