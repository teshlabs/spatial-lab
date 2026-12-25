// The speaker decoder keeps a sound where it was, and the engine's feeds put a placed sound, a
// dry one and an object where they belong.
#include <memory>
#include "../engine.h"
#include "check.h"
#include "host.h"

int main() {
  SpeakerPanner panner;
  const speakers::Decoder decoder(panner, Layout::Immersive714);
  // Where each channel is, in radians.
  const float az[12] = {30, -30, 0, 0, 135, -135, 90, -90, 45, -45, 135, -135};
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
    expect(channel[3] == 0, "nothing goes to the low channel");
    if (kind == Engine::Feed::Speakers) {
      whole = leftSide + rightSide;
      expect(channel[6] > 10 * rightSide, "left is in the left side speaker");
      expect(leftSide > 10 * rightSide, "and hardly on the right");
    } else {
      expect(object > 0.1, "the object carries the sound");
      // Reflections stay in the bed; the direct sound is in one or the other, not both.
      near("bed and object against the speaker mix", (leftSide + rightSide + object) / whole, 1, 0.1);
      near("object azimuth", engine->objectPlace(0, 0)[0], 90, 1e-3);
    }
  }

  // A sent sound comes from the speakers chosen, at the levels chosen, and its bass from the
  // low channel. A file of objects keeps it in the bed.
  for (auto kind : {Engine::Feed::Speakers, Engine::Feed::Objects}) {
    auto engine = std::make_unique<Engine>();
    SourceParams p;
    p.azimuth = 90 * kPi / 180;
    p.room = 0;
    engine->setLayout(Layout::Immersive714);
    engine->setSource(0, 1, p);
    float levels[12] = {};
    levels[2] = 0.5f;   // centre
    levels[7] = 1;      // right side
    engine->setSends(0, 1, levels, 12);
    engine->setFeed(kind);
    Noise noise;
    double channel[12] = {}, object = 0;
    // The bed has the sides before the backs, as the speaker mix does not.
    const int count = kind == Engine::Feed::Objects ? 10 : 12;
    for (int block = 0; block < 200; ++block) {
      float left[kBlock], right[kBlock];
      for (int i = 0; i < kBlock; ++i) engine->input(0, 0)[i] = 0.1f * noise.next();
      engine->process(left, right);
      for (int i = 0; i < kBlock; ++i) {
        for (int c = 0; c < count; ++c) channel[c] += double(engine->feed(c)[i]) * engine->feed(c)[i];
        object += double(engine->object(0, 0)[i]) * engine->object(0, 0)[i];
      }
    }
    near("centre against right side, dB", 10 * std::log10(channel[2] / channel[7]), -6.02, 0.1);
    expect(channel[0] == 0 && channel[1] == 0 && channel[6] == 0, "nothing from speakers not chosen");
    expect(object == 0, "a sent sound is no object");
    // Noise up to 24 kHz through 120 Hz keeps about one part in two hundred.
    const double share = 10 * std::log10(channel[3] / channel[7]);
    expect(share < -20 && share > -26, "the low channel has the bass alone");
  }

  // On headphones with no speaker layout there is nowhere to send to.
  {
    auto plain = std::make_unique<Engine>(), sent = std::make_unique<Engine>();
    const float levels[2] = {0, 1};
    for (Engine* engine : {plain.get(), sent.get()}) engine->setSource(0, 1, SourceParams{});
    sent->setSends(0, 1, levels, 2);
    Noise noise;
    bool same = true;
    for (int block = 0; block < 50; ++block) {
      float a[2][kBlock], b[2][kBlock];
      for (int i = 0; i < kBlock; ++i) plain->input(0, 0)[i] = sent->input(0, 0)[i] = 0.1f * noise.next();
      plain->process(a[0], a[1]);
      sent->process(b[0], b[1]);
      same = same && std::equal(&a[0][0], &a[0][0] + 2 * kBlock, &b[0][0]);
    }
    expect(same, "sends change nothing with no speakers");
  }

  // Every layout: a sound on a speaker is that speaker alone, power is held wherever a sound is,
  // left and right mirror each other, and nothing reaches the low channel.
  for (int l = 0; l < int(Layout::Count); ++l) {
    const Layout layout = static_cast<Layout>(l);
    const SpeakerPanner::Set& set = SpeakerPanner::set(layout);
    float share[SpeakerPanner::kSpeakers], mirror[SpeakerPanner::kSpeakers];
    bool alone = true, mirrored = true, held = true;
    for (int c = 0; c < set.count; ++c) {
      const int point = set.point[c];
      if (point < 0) continue;
      panner.speakers(layout, SpeakerPanner::speakerAzimuth(point), SpeakerPanner::speakerElevation(point), share);
      alone = alone && share[point] > 0.999f;
    }
    for (int e = -80; e <= 90; e += 5)
      for (int a = -180; a < 180; a += 3) {
        const float azimuth = float(a) * kPi / 180, elevation = float(e) * kPi / 180;
        panner.speakers(layout, azimuth, elevation, share);
        panner.speakers(layout, -azimuth, elevation, mirror);
        double power = 0;
        for (int i = 0; i < SpeakerPanner::kSpeakers; ++i) {
          power += double(share[i]) * share[i];
        }
        held = held && std::abs(power - 1) < 1e-3;
        // Straight behind is its own mirror only in layouts with a matching pair there.
        for (int c = 0; c < set.count; ++c) {
          const int point = set.point[c];
          if (point < 0 || std::abs(a) == 180) continue;
          const float az = SpeakerPanner::speakerAzimuth(point), el = SpeakerPanner::speakerElevation(point);
          for (int d = 0; d < set.count; ++d) {
            const int twin = set.point[d];
            if (twin < 0 || SpeakerPanner::speakerElevation(twin) != el) continue;
            if (std::abs(std::remainder(SpeakerPanner::speakerAzimuth(twin) + az, 2 * kPi)) > 1e-4f) continue;
            mirrored = mirrored && std::abs(share[point] - mirror[twin]) < 1e-3f;
          }
        }
      }
    expect(alone, "a sound on a speaker is that speaker alone");
    expect(held, "power is held wherever a sound is");
    expect(mirrored, "left and right mirror each other");

    speakers::Decoder own(panner, layout);
    auto engine = std::make_unique<Engine>();
    engine->setLayout(layout);
    SourceParams p;
    p.azimuth = 90 * kPi / 180;
    p.mode = Mode::Near;
    p.room = 0;
    engine->setSource(0, 1, p);
    engine->setFeed(Engine::Feed::Speakers);
    Noise noise;
    double left = 0, right = 0, low = 0;
    for (int block = 0; block < 60; ++block) {
      float l1[kBlock], r1[kBlock];
      for (int i = 0; i < kBlock; ++i) engine->input(0, 0)[i] = 0.1f * noise.next();
      engine->process(l1, r1);
      // Headphones have no speakers to name: their file is 7.1.4.
      const SpeakerPanner::Set& fed = SpeakerPanner::set(layout == Layout::Free ? Layout::Immersive714 : layout);
      for (int c = 0; c < fed.count; ++c)
        for (int i = 0; i < kBlock; ++i) {
          const double v = double(engine->feed(c)[i]) * engine->feed(c)[i];
          if (fed.point[c] < 0) low += v;
          else if (SpeakerPanner::speakerAzimuth(fed.point[c]) > 0.1f) left += v;
          else if (SpeakerPanner::speakerAzimuth(fed.point[c]) < -0.1f) right += v;
        }
    }
    expect(low == 0 && left > 4 * right && left > 0, "a sound on the left is in the left speakers of its file");
  }
  return result();
}
