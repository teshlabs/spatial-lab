#include "engine.h"
#include <algorithm>
#include <cmath>
#include <vector>

namespace {
constexpr int kShortBank = 2;

constexpr float kRate = 48000.f;
constexpr float kPositionSeconds = 0.025f;   // hides the shake of a finger
constexpr float kModeSeconds = 0.008f;
constexpr float kReflectionLevel = 0.125f;   // -18 dB under the direct sound

float smoothing(float seconds) { return 1.f - std::exp(-float(kBlock) / (kRate * seconds)); }

// Closer sounds leave a longer gap before the first reflection: 25 ms at 0.5 m, 5 ms at 10 m.
int reflectionGap(float distance) {
  const float t = std::min(1.f, std::max(0.f, std::log(distance / 0.5f) / std::log(20.f)));
  return int(0.001f * (25.f - 20.f * t) * kRate + 0.5f);
}

// The gain that makes pink noise through `taps` as loud to the ear as half its power, which is
// what each ear gets of a dry sound in the middle. Loudness weighting from ITU-R BS.1770.
float levelFor(const int16_t* taps, float scale) {
  auto power = [](double b0, double b1, double b2, double a1, double a2, double w) {
    const double c = std::cos(w), s = std::sin(w), c2 = std::cos(2 * w), s2 = std::sin(2 * w);
    const double nr = b0 + b1 * c + b2 * c2, ni = -b1 * s - b2 * s2;
    const double dr = 1 + a1 * c + a2 * c2, di = -a1 * s - a2 * s2;
    return (nr * nr + ni * ni) / (dr * dr + di * di);
  };
  double flat = 0, through = 0;
  constexpr int kSteps = 400;
  // Equal steps in pitch give every octave the same weight, as in pink noise.
  for (int i = 0; i < kSteps; ++i) {
    const double w = 2 * 3.141592653589793 * 20.0 * std::pow(1000.0, (i + 0.5) / kSteps) / kRate;
    const double k = power(1.53512485958697, -2.69169618940638, 1.19839281085285, -1.69065929318241,
                           0.73248077421585, w) *
                     power(1, -2, 1, -1.99004745483398, 0.99007225036621, w);
    double re = 0, im = 0;
    for (int n = 0; n < Head::kTaps; ++n) {
      re += double(taps[n]) * scale * std::cos(w * n);
      im -= double(taps[n]) * scale * std::sin(w * n);
    }
    flat += k;
    through += k * (re * re + im * im);
  }
  return float(std::sqrt(0.5 * flat / through));
}

}  // namespace

Engine::Engine() {
  bassSplit_.set(120);
  std::fill_n(keyBlocks_, kMaxSources, -1);
  early_.resize(kMaxSources);
  for (int i = 0; i < kMaxDelays; ++i) delays_[i].attach(&echoMemory_);
  encode3(100.f * kPi / 180.f, 0, reflectionGains_[0]);
  encode3(-100.f * kPi / 180.f, 0, reflectionGains_[1]);
  static const int delays[2][3] = {{113, 337, 601}, {151, 281, 743}};
  for (auto& source : sources_)
    for (int side = 0; side < 2; ++side)
      for (int i = 0; i < 3; ++i) source.decor[side][i].delay = delays[side][i];
  for (int k = 0; k < harmattan::kDirections; ++k) {
    const float* d = harmattan::direction(k);
    encode3(std::atan2(d[1], d[0]), std::asin(d[2]), echoGains_[k]);
  }
  // The reverb's lines are heard from sixteen directions spread evenly over a sphere.
  for (int i = 0; i < RoomReverb::kLines; ++i) {
    const float z = 1 - 2 * (float(i) + 0.5f) / RoomReverb::kLines;
    const float turn = std::fmod(float(i) * 2.399963f, 2 * kPi);   // the golden angle
    encode3(turn, std::asin(z), reverbField_[i]);
  }
}

void Engine::setFilters(const float* directLeft, const float* directRight,
                        const float* ambientLeft, const float* ambientRight) {
  const float* direct[2] = {directLeft, directRight};
  const float* ambient[2] = {ambientLeft, ambientRight};
  std::vector<float> tail(kAmbientTaps);
  for (int ear = 0; ear < 2; ++ear)
    for (int c = 0; c < kField; ++c) {
      const float* d = direct[ear] + c * kDirectTaps;
      direct_.setFilter(fft_, int(Renderer::Field), c, ear, d, kDirectTaps);
      const float* a = ambient[ear] + c * kAmbientTaps;
      for (int i = 0; i < kAmbientTaps; ++i) tail[i] = a[i] - (i < kDirectTaps ? kAmbientDirectGain * d[i] : 0);
      room_.setFilter(fft_, int(Renderer::Field), c, ear, tail.data(), kAmbientTaps);
      roomTail(d, a, tail.data());
      room_.setFilter(fft_, int(Renderer::Heads), c, ear, tail.data(), kAmbientTaps - kTailLead);
      const int length = shorten(tail.data());
      room_.setFilter(fft_, kShortBank, c, ear, tail.data(), length);
    }
}

void Engine::roomTail(const float* direct, const float* ambient, float* tail) {
  // The head renderer's tail starts earlier than the field's and is already at its level.
  for (int i = 0; i < kAmbientTaps - kTailLead; ++i) {
    const int at = i + kTailLead;
    tail[i] = kBinauralGain * (ambient[at] - (at < kDirectTaps ? kAmbientDirectGain * direct[at] : 0));
  }
}

int Engine::shorten(float* tail) {
  constexpr int kFade = 512;
  for (int i = 0; i < kFade; ++i)
    tail[kShortTail - kFade + i] *= float(0.5 + 0.5 * std::cos(3.141592653589793 * (i + 1) / kFade));
  return kShortTail;
}

void Engine::setHead(const float* directions, int count, const int16_t* taps, float scale, const float* field) {
  head_.load(fft_, directions, count, taps, scale);
  // The level is set from the filter for straight ahead, which both ears share.
  int source = 0;
  float closest = -2;
  for (int i = 0; i < count; ++i)
    if (directions[3 * i] > closest) {
      closest = directions[3 * i];
      source = i;
    }
  const float gain = levelFor(taps + size_t(source) * 2 * Head::kTaps, scale);
  head_.scale(gain);
  aimSpeakers();
  std::vector<float> block(kFieldHeadTaps);
  for (int ear = 0; ear < 2; ++ear)
    for (int c = 0; c < kField; ++c) {
      for (int i = 0; i < kFieldHeadTaps; ++i) block[i] = gain * field[(size_t(ear) * kField + c) * kFieldHeadTaps + i];
      direct_.setFilter(fft_, int(Renderer::Heads), c, ear, block.data(), kFieldHeadTaps);
    }
  // What this head hears in a diffuse field, for the second room model's tails.
  {
    constexpr int kPoints = rooms::HeadShape::kPoints;
    Fft<rooms::HeadShape::kTaps> fine;
    double power[kPoints] = {}, both[kPoints] = {};
    for (int d = 0; d < count; ++d) {
      float re[2][kPoints], im[2][kPoints];
      for (int ear = 0; ear < 2; ++ear) {
        float block[rooms::HeadShape::kTaps] = {};
        for (int i = 0; i < Head::kTaps; ++i) block[i] = gain * scale * float(taps[(size_t(d) * 2 + size_t(ear)) * Head::kTaps + size_t(i)]);
        fine.forward(block, re[ear], im[ear]);
      }
      for (int k = 0; k < kPoints; ++k) {
        power[k] += 0.5 * (double(re[0][k]) * re[0][k] + double(im[0][k]) * im[0][k] + double(re[1][k]) * re[1][k] + double(im[1][k]) * im[1][k]) / count;
        both[k] += (double(re[0][k]) * re[1][k] + double(im[0][k]) * im[1][k]) / count;
      }
    }
    headShape_.design(power, both);
  }
  for (int ear = 0; ear < 2; ++ear)
    for (int ch = 0; ch < 4; ++ch)
      for (int i = 0; i < kFieldHeadTaps; ++i)
        fieldFirst_[(ear * 4 + ch) * kFieldHeadTaps + i] = gain * field[(size_t(ear) * kField + size_t(ch)) * kFieldHeadTaps + size_t(i)];
  // A room made for another head is made again.
  if (environment_ && second()) designRoom();
  aimEnvironment();
  reset();
}

float Engine::earlyTarget(float distance) const {
  const float time = std::max(space_.mid, 0.02f), volume = std::max(space_.volume(), 1.f);
  return 312.f * time / volume * std::exp(-0.04f * distance / time) * (1 - std::exp(-13.816f * diffuse_->mixing() / time));
}

float Engine::tailShareAt(float distance) const {
  // A measured response holds its own distance's share; the car has no tail to share.
  if (given_[9] >= 4.f) return 1;
  const float from = given_[9] == 2.f ? rooms::kJackLyons.metres : given_[9] == 3.f ? rooms::kYorkMinster.metres : 0.f;
  return std::exp(-0.02f * (distance - from) / std::max(space_.mid, 0.02f));
}

void Engine::setRoomParts(int index, float early, float tail) {
  if (index < 0 || index >= kMaxSources) return;
  const auto share = [](float v) { return std::isfinite(v) ? std::min(4.f, std::max(0.f, v)) : 1.f; };
  sources_[size_t(index)].earlyShare = share(early);
  sources_[size_t(index)].tailShare = share(tail);
}

void Engine::setBody(int index, float facing, float opening, float muffle, bool doppler, bool nearHead) {
  if (index < 0 || index >= kMaxSources || !std::isfinite(facing + opening + muffle)) return;
  Source& s = sources_[size_t(index)];
  s.facing = std::fabs(std::remainder(facing, 2 * kPi));
  if (opening != s.opening) s.radiated = opening >= 2 * kPi - 0.01f ? 1.f : body::radiated(std::max(0.f, opening));
  s.opening = opening;
  s.muffle = std::min(1.f, std::max(0.f, muffle));
  s.nearHead = nearHead;
  if (!doppler && s.doppler >= 0) {
    dopplers_[size_t(s.doppler)].used = false;
    s.doppler = -1;
  }
  for (int i = 0; doppler && s.doppler < 0 && i < kDopplers; ++i) {
    Doppler& unit = dopplers_[size_t(i)];
    if (unit.used) continue;
    unit.used = true;
    for (auto& line : unit.line) line.clear();
    s.doppler = i;
    s.delayNow = -1;
  }
}

void Engine::setEnvironment(const float* p) {
  const bool had = environment_;
  environment_ = p != nullptr;
  if (!p) return;
  // Sent with every change to the song; only a different space is worked out again.
  if (had && std::equal(p, p + kEnvironment, given_)) return;
  std::copy(p, p + kEnvironment, given_);
  space_ = {p[0], p[1], p[2], p[3], p[4], p[5], p[6], p[7], p[8]};
  for (auto& e : early_) e.retune();
  if (second()) {
    designRoom();
    diffuse_->clear();
    if (!had)
      for (auto& e : early_) e.clear();
    aimEnvironment();
    return;
  }
  // 0.707 of a source is what each ear has of it dry, a metre away in front.
  // The diffuse field's energy takes in the first reflections, which are already there one by
  // one; the tail gets what is left, for a sound a metre ahead.
  const float ahead[3] = {1, 0, 0};
  const float first = environment::energy(space_, ahead);
  const float whole = space_.reverberant();
  tail_.set(space_, 0.7071f * std::sqrt(std::max(whole - first, 0.25f * whole)));
  if (!had) {
    tail_.clear();
    for (auto& e : early_) e.clear();
  }
  aimEnvironment();
}

// The second model's response: shaped to the head for ears, and two unrelated sources for a
// speaker file.
void Engine::designRoom() {
  if (!diffuse_) diffuse_ = std::make_unique<rooms::Tail>();
  rooms::decays(space_.low, space_.mid, space_.high, decay_);
  static const rooms::HeadShape flat;
  const bool speakers = feed_ != Feed::None;
  const rooms::HeadShape& shape = speakers ? flat : headShape_;
  const float* field = speakers ? nullptr : fieldFirst_;
  if (given_[9] == 2.f) diffuse_->measured(shape, rooms::kJackLyons, field);
  else if (given_[9] == 3.f) diffuse_->measured(shape, rooms::kYorkMinster, field);
  else if (given_[9] == 4.f) diffuse_->car(space_, space_.mid, field);
  else if (given_[9] == 5.f) diffuse_->car(shape, space_, field);
  else diffuse_->design(shape, decay_, space_.volume());
}

void Engine::aimSpeakers() {
  if (!head_.loaded()) return;
  for (int i = 0; i < SpeakerPanner::kSpeakers; ++i) {
    const float az = SpeakerPanner::speakerAzimuth(i), el = SpeakerPanner::speakerElevation(i);
    speakerDirection_[i] = filterToward(std::cos(az) * std::cos(el), std::sin(az) * std::cos(el), std::sin(el));
  }
}

void Engine::setListener(float yaw, float pitch, float roll) {
  if (yaw == listener_.yaw && pitch == listener_.pitch && roll == listener_.roll) return;
  listener_ = {yaw, pitch, roll};
  ++turns_;
  aimSpeakers();
  aimEnvironment();
}

void Engine::aimEnvironment() {
  if (!head_.loaded()) return;
  for (int k = 0; k < environment::kDirections; ++k) {
    const float* d = environment::direction(k);
    earlyDirection_[k] = filterToward(d[0], d[1], d[2]);
  }
}

// Gives the reflections gathered this block to the head, or to the speakers standing round it.
void Engine::placeEnvironment() {
  constexpr int kDirections = environment::kDirections;
  const float kept = std::sqrt(1 - space_.absorption(space_.mid));
  const float high = std::sqrt(1 - space_.absorption(space_.high)) / std::max(kept, 1e-3f);
  const float step = 1 - std::exp(-2 * kPi * 2500 / kRate);
  for (int k = 0; k < kDirections; ++k) {
    float sum[kBlock] = {};
    bool used = false;
    // A second reflection has met two surfaces, and loses the treble twice.
    for (int order = 0; order < 2; ++order) {
      const int bus = order * kDirections + k;
      if (!mix().earlyUsed[bus] && std::fabs(dull_[bus]) < 1e-9f) continue;
      used = true;
      // The second model has dulled each reflection by its own surfaces already.
      const float share = second() ? 1.f : std::min(1.f, order ? high * high : high);
      float low = dull_[bus];
      for (int i = 0; i < kBlock; ++i) {
        const float x = mix().earlyBus[bus][i];
        low += step * (x - low) + 1e-20f;
        sum[i] += share * x + (1 - share) * low;
      }
      dull_[bus] = low;
    }
    if (used) earlyQuiet_[k] = 0;
    else if (earlyQuiet_[k] <= Head::kParts) ++earlyQuiet_[k];
    if (earlyQuiet_[k] > Head::kParts) continue;
    if (!bySpeakers()) {
      voices_.add(fft_, head_, VoicePool::fixed(SpeakerPanner::kSpeakers + k), sum, earlyDirection_[k]);
      continue;
    }
    const float* d = environment::direction(k);
    float share[SpeakerPanner::kSpeakers];
    panner_.speakers(placedIn(), std::atan2(d[1], d[0]), std::asin(d[2]), share);
    for (int n = 0; n < SpeakerPanner::kSpeakers; ++n) {
      if (share[n] == 0) continue;
      mix().speakerFed[n] = true;
      for (int i = 0; i < kBlock; ++i) mix().speakerBus[n][i] += share[n] * sum[i];
    }
  }
}

void Engine::setRenderer(Renderer renderer) {
  if (renderer == renderer_) return;
  renderer_ = renderer;
  reset();
}

void Engine::setSource(int index, int channels, const SourceParams& params) {
  Source& s = sources_[index];
  // A NaN would stick in the smoothed position for good, so such settings are ignored.
  if (!std::isfinite(params.azimuth + params.elevation + params.distance + params.width + params.gain)) return;
  const bool began = !s.active;
  if (began || s.channels != channels) clear(s);
  s.active = true;
  s.channels = channels;
  s.params = params;
  if (began) findLeads();
}

void Engine::setBox(int index, bool on, float size, float snap, int zones) {
  Source& s = sources_[index];
  if (!std::isfinite(size + snap)) return;
  s.boxed = on;
  s.size = std::min(1.f, std::max(0.f, size));
  s.snap = snap;
  s.zones = zones;
}

void Engine::shares(const Source& s, float azimuth, float elevation, float out[SpeakerPanner::kSpeakers]) const {
  if (!inBox(s)) return panner_.speakers(placedIn(), azimuth, elevation, out);
  panner_.room(placedIn(), allocentric::fromDirection(azimuth, elevation), 0, -1, s.zones, out);
}

void Engine::encodeFor(const Source& s, float azimuth, float elevation, float out[kField]) const {
  if (!inBox(s)) return panner_.encode(placedIn(), azimuth, elevation, out);
  float share[SpeakerPanner::kSpeakers];
  shares(s, azimuth, elevation, share);
  panner_.field(share, out);
}

void Engine::setSends(int index, float bass, const float* levels, int count) {
  Source& s = sources_[index];
  const auto level = [](float v) { return std::isfinite(v) ? std::min(1.f, std::max(0.f, v)) : 0.f; };
  s.sendCount = std::min(std::max(count, 0), SpeakerPanner::kChannels);
  for (int c = 0; c < s.sendCount; ++c) s.toSpeakers[c] = level(levels[c]);
  s.bass = level(bass);
  // Past a whole send: the sound goes to the low channel and nowhere else, as the low channel of
  // an imported mix does. On headphones it is heard as any sound is.
  s.lowOnly = bass > 1;
}

void Engine::sendTo(const Source& s, int channel, float gain, float out[SpeakerPanner::kSpeakers]) const {
  const SpeakerPanner::Set& from = SpeakerPanner::set(layout_);
  const SpeakerPanner::Set& to = SpeakerPanner::set(placedIn());
  std::fill(out, out + SpeakerPanner::kSpeakers, 0.f);
  for (int c = 0; c < std::min(s.sendCount, from.count); ++c) {
    const int point = from.point[c];
    if (point < 0 || s.toSpeakers[c] == 0) continue;
    const float azimuth = SpeakerPanner::speakerAzimuth(point), elevation = SpeakerPanner::speakerElevation(point);
    // Each side of a stereo sound goes to the speakers on its side, and half of each to those
    // on the middle line.
    float side = 1;
    if (s.channels == 2) {
      const float left = std::sin(azimuth) * std::cos(elevation);
      side = std::fabs(left) < 1e-3f ? 0.5f : (left > 0) == (channel == 0) ? 1.f : 0.f;
    }
    const float level = gain * s.toSpeakers[c] * side;
    if (level == 0) continue;
    if (std::find(to.point, to.point + to.count, point) != to.point + to.count) {
      out[point] += level;
    } else {
      // A speaker the file being made does not have: it is stood in for.
      float share[SpeakerPanner::kSpeakers];
      panner_.speakers(placedIn(), azimuth, elevation, share);
      for (int k = 0; k < SpeakerPanner::kSpeakers; ++k) out[k] += level * share[k];
    }
  }
}

bool Engine::filterBass() {
  Mix& m = mixes_[0];
  // The filter rings on for a moment after its input stops.
  bassQuiet_ = m.bassFed ? 0 : std::min(bassQuiet_ + 1, 64);
  if (bassQuiet_ == 64) return false;
  for (int i = 0; i < kBlock; ++i) {
    float x = m.bassBus[i] + 1e-18f;
    for (auto& section : bassSections_) x = section.tick(bassSplit_.a1, bassSplit_.a2, bassSplit_.a3, x).low;
    bass_[i] = x;
  }
  return true;
}

void Engine::removeSource(int index) {
  Source& s = sources_[index];
  s.active = false;
  s.sendCount = 0;
  s.bass = s.bassNow = 0;
  s.pathCount = 0;
  setBody(index, 0, 2 * kPi, 0, false, false);
  release(s);
  releaseFan(s);
  releaseTrio(s);
  setEffects(index, nullptr, 0);
}

void Engine::releaseEchoes(int unit) {
  for (EchoPoint& e : echoPoints_[unit]) {
    if (e.point.voice >= 0) voices_.give(e.point.voice);
    e = {};
  }
}

void Engine::readMeter(int index, int type, float* out) {
  if (index < 0 || index >= kMaxSources) return;
  Source& s = sources_[index];
  if (Fx(type) == Fx::GiveWay) {
    out[0] = s.follower.amount();
    out[1] = out[2] = 0;
    return;
  }
  if (Fx(type) == Fx::Mainland) {
    out[0] = s.turnedDown[0];
    out[1] = s.turnedDown[1];
    out[2] = 0;
    s.turnedDown[0] = s.turnedDown[1] = 0;
    return;
  }
  if (Fx(type) == Fx::Owambe) {
    out[0] = out[1] = out[2] = 0;
    if (s.fanUnit < 0) return;
    const Fan& fan = fans_[s.fanUnit];
    out[0] = fan.fold.loss();
    for (const Point& p : fan.placed.points) out[1] += p.field;
    out[2] = fan.fold.measured();
    return;
  }
  if (Fx(type) == Fx::Keke) {
    for (int v = 0; v < keke::kVoices; ++v) out[v] = s.trioUnit >= 0 ? trios_[s.trioUnit].dsp.turn(v) : 0.f;
    return;
  }
  if (Fx(type) != Fx::Delay) return s.effects.readMeter(Fx(type), out);
  out[0] = out[1] = out[2] = 0;
  if (s.delayUnit < 0) return;
  for (const EchoPoint& e : echoPoints_[s.delayUnit]) out[0] += e.point.field;
  out[1] = delays_[s.delayUnit].starved();
}

// Hands back the sound's voices.
void Engine::release(Source& s) {
  for (Point* points : {s.points, s.side}) {
    for (int v = 0; v < kPoints; ++v) {
      if (points[v].voice >= 0) voices_.give(points[v].voice);
      points[v] = {};
    }
  }
  if (s.fanUnit >= 0) releasePoints(fans_[s.fanUnit].placed);
  if (s.trioUnit >= 0) releasePoints(trios_[s.trioUnit].placed);
}

template <int N>
bool Engine::quiet(const Placed<N>& placed) {
  return std::all_of(placed.points, placed.points + N, [](const Point& p) { return p.voice < 0 && !p.field; });
}

void Engine::releaseFan(Source& s) {
  if (s.fanUnit < 0) return;
  releasePoints(fans_[s.fanUnit].placed);
  fans_.give(s.fanUnit);
  s.fanUnit = -1;
}

void Engine::releaseTrio(Source& s) {
  if (s.trioUnit < 0) return;
  releasePoints(trios_[s.trioUnit].placed);
  trios_.give(s.trioUnit);
  s.trioUnit = -1;
}

template <int N>
void Engine::releasePoints(Placed<N>& placed) {
  for (Point& p : placed.points) {
    if (p.voice >= 0) voices_.give(p.voice);
    p = {};
  }
}

// Where point `i` is to be heard from by the end of this block, at what level.
template <int N>
void Engine::aimPoint(const Source& s, const Placed<N>& placed, PlaceGains<N>& to, int i, float azimuth, float elevation,
                      float gain) {
  const bool own = heads() && !bySpeakers();
  const bool speakers = bySpeakers();
  float g[kField];
  encodeFor(s, azimuth, elevation, g);
  const bool voiced = own && !placed.points[i].field;
  for (int h = 0; h < kField; ++h) to.direct[i][h] = voiced || speakers ? 0.f : g[h] * gain;
  to.head[i] = voiced ? gain : 0.f;
  to.seen[i] = gain;
  if (speakers) {
    shares(s, azimuth, elevation, to.speaker[i]);
    for (float& share : to.speaker[i]) share *= gain;
  }
  to.azimuth[i] = azimuth;
  to.elevation[i] = elevation;
}

// Gives each point that starts to sound a voice. When none is free it joins the field, and stays
// there until it has been silent. True when one was refused, so that the block is aimed again.
template <int N>
bool Engine::claim(Placed<N>& placed, const PlaceGains<N>& to) {
  const bool own = heads() && !bySpeakers();
  const auto none = [](float v) { return v == 0; };
  bool refused = false;
  for (int i = 0; i < N; ++i) {
    Point& point = placed.points[i];
    if (own && to.head[i] != 0 && point.voice < 0) {
      point.voice = voices_.take();
      if (point.voice < 0) point.field = refused = true;
    }
    if (point.field && to.head[i] == 0 && std::all_of(to.direct[i], to.direct[i] + kField, none) &&
        std::all_of(placed.now.direct[i], placed.now.direct[i] + kField, none))
      point.field = false;
  }
  return refused;
}

// One block of point `i`, gliding to where it was aimed.
template <int N>
void Engine::soundPoint(Placed<N>& placed, int i, const float* signal, const PlaceGains<N>& to) {
  addField(signal, placed.now.direct[i], to.direct[i], mix().directBus);
  renderVoice(placed.points[i], signal, placed.now.head[i], to.head[i], to.azimuth[i], to.elevation[i]);
  placed.now.head[i] = to.head[i];
  for (int k = 0; k < SpeakerPanner::kSpeakers; ++k) {
    float& level = placed.now.speaker[i][k];
    const float target = to.speaker[i][k];
    if (level == 0 && target == 0) continue;
    mix().speakerFed[k] = true;
    addGlide(signal, level, target, mix().speakerBus[k]);
  }
  mix().overflow += placed.points[i].field;
  if (to.seen[i] != 0) {
    float energy = 0;
    for (int n = 0; n < kBlock; ++n) energy += signal[n] * signal[n];
    heard(to.azimuth[i], energy * to.seen[i] * to.seen[i]);
  }
}

// Glides Owambe's knobs towards where they are set.
void Engine::tune(Fan& fan, const FxSlot* slot) {
  if (slot)
    for (int k = 0; k < owambe::kParams; ++k) fan.set[k] = owambe::kept(k, slot->p[k]);
  const float step = fan.fresh ? 1.f : 0.25f;
  fan.fresh = false;
  const auto glide = [step](float& now, float to) {
    now += step * (to - now);
    if (std::fabs(to - now) < 1e-4f) now = to;
  };
  glide(fan.lift, fan.set[owambe::kLift] * kPi / 180);
  glide(fan.centre, fan.set[owambe::kCentre]);
  for (int c = 0; c < 2; ++c) fan.split[c].tune(fan.centre);
  float edges[owambe::kBands];
  owambe::edges(fan.centre, edges);
  for (int b = 0; b < owambe::kBands; ++b) {
    const float degrees = fan.set[owambe::kSub + b];
    glide(fan.width[b], degrees * kPi / 180);
    // A band that is barely spread is barely blurred, so that at no width the two sides add up.
    glide(fan.amount[b], fan.set[owambe::kBlur] * std::min(1.f, degrees / 30));
    fan.blur[b].tune(edges[b], b + 1 < owambe::kBands ? edges[b + 1] : 20000.f);
  }
}

// Splits the sound and places each part.
void Engine::renderFan(Source& s, Fan& fan, const float direct[][kBlock], const PlaceGains<owambe::kPoints>& to,
                       float whole, float azimuth) {
  const bool stereo = s.channels == 2;
  float parts[2][owambe::kParts][kBlock];
  for (int c = 0; c < s.channels; ++c)
    for (int i = 0; i < kBlock; ++i) {
      float out[owambe::kParts];
      fan.split[c].tick(direct[c][i], out);
      for (int k = 0; k < owambe::kParts; ++k) parts[c][k][i] = out[k];
    }
  float signals[owambe::kPoints][kBlock];
  for (int i = 0; i < kBlock; ++i) signals[0][i] = parts[0][0][i] + (stereo ? parts[1][0][i] : 0.f);
  for (int b = 0; b < owambe::kBands; ++b) {
    const float from = fan.amountWas[b], step = (fan.amount[b] - from) / kBlock;
    fan.amountWas[b] = fan.amount[b];
    for (int i = 0; i < kBlock; ++i) {
      const float k = from + step * float(i + 1), level = 1 / std::sqrt(1 + k * k);
      const float left = parts[0][b + 1][i], turned = fan.blur[b].tick(0, left);
      const float right = stereo ? parts[1][b + 1][i] : left;
      const float other = stereo ? fan.blur[b].tick(1, right) : turned;
      signals[1 + 2 * b][i] = level * (left + k * turned);
      signals[2 + 2 * b][i] = level * (right - k * other);
    }
  }
  bool heardAny = false;
  for (int p = 0; p < owambe::kPoints; ++p) {
    soundPoint(fan.placed, p, signals[p], to);
    heardAny = heardAny || to.head[p] != 0;
  }

  // The fold to mono, with the sound spread and with it left where it is.
  float together[Head::kStride] = {}, spread[Head::kStride] = {};
  const float step = (whole - fan.whole) / kBlock;
  for (int c = 0; c < s.channels; ++c) {
    float block[kFftSize], x[Head::kStride];
    std::copy(fan.last[c], fan.last[c] + kBlock, block);
    for (int i = 0; i < kBlock; ++i) block[kBlock + i] = fan.last[c][i] = direct[c][i] * (fan.whole + step * float(i + 1));
    if (!heardAny) continue;
    fft_.forward(block, x, x + kPadded);
    const float half = stereo ? (c ? -0.5f : 0.5f) * s.params.width : 0.f;
    const float height = std::atan2(s.pos[2], std::hypot(s.pos[0], s.pos[1]));
    const int direction = head_.nearest(std::cos(azimuth + half) * std::cos(height),
                                        std::sin(azimuth + half) * std::cos(height), std::sin(height));
    VoicePool::foldOne(head_, x, direction, together);
  }
  fan.whole = whole;
  if (!heardAny) {
    fan.fold = {};   // not heard through a head, so there is nothing to measure
    return;
  }
  for (int p = 0; p < owambe::kPoints; ++p)
    if (fan.placed.points[p].voice >= 0 && to.head[p] != 0)
      voices_.fold(head_, fan.placed.points[p].voice, fan.placed.points[p].direction, spread);
  float energy[2] = {0, 0};
  float time[kFftSize];
  for (int n = 0; n < 2; ++n) {
    float* m = n ? spread : together;
    fft_.inverse(m, m + kPadded, time);
    for (int i = kBlock; i < kFftSize; ++i) energy[n] += time[i] * time[i];
  }
  fan.fold.take(energy[0], energy[1]);
}

void Engine::setEffects(int index, const FxSlot* slots, int count) {
  Source& s = sources_[index];
  // Oriki's unit is lent before the settings go in, as it is what keeps them.
  bool tuned = false;
  for (int i = 0; i < count; ++i) tuned = tuned || slots[i].type == int(Fx::Oriki);
  if (tuned && s.tuneUnit < 0) {
    s.tuneUnit = tunes_.take();
    if (s.tuneUnit >= 0) {
      tunes_[s.tuneUnit].takeTurn(s.tuneUnit);
      s.effects.lend(&tunes_[s.tuneUnit]);
    }
  } else if (!tuned && s.tuneUnit >= 0) {
    s.effects.lend(static_cast<oriki::Oriki*>(nullptr));
    tunes_.give(s.tuneUnit);
    s.tuneUnit = -1;
  }
  s.effects.set(slots, count);
  if (s.effects.find(Fx::Owambe) && s.fanUnit < 0) s.fanUnit = fans_.take();
  if (s.effects.find(Fx::Keke) && s.trioUnit < 0) s.trioUnit = trios_.take();
  const bool slowed = s.effects.find(Fx::GoSlow) != nullptr;
  if (slowed && s.slowUnit < 0) {
    s.slowUnit = slows_.take();
    if (s.slowUnit >= 0) s.effects.lend(&slows_[s.slowUnit]);
  } else if (!slowed && s.slowUnit >= 0) {
    s.effects.lend(static_cast<goslow::Memory*>(nullptr));
    slows_.give(s.slowUnit);
    s.slowUnit = -1;
  }
  const bool wants = s.effects.find(Fx::Delay) != nullptr;
  if (wants && s.delayUnit < 0) {
    s.delayUnit = delays_.take();
  } else if (!wants && s.delayUnit >= 0) {
    releaseEchoes(s.delayUnit);
    delays_[s.delayUnit].clear();
    delays_.give(s.delayUnit);
    s.delayUnit = -1;
    for (auto& e : s.echo) std::fill(e, e + kField, 0.f);
    s.delayIn = 0;
  }
  if (const FxSlot* give = s.effects.find(Fx::GiveWay)) std::copy_n(give->p, giveway::kParams, s.giveWay);
  findLeads();
  if (!s.effects.find(Fx::Reverb)) s.send = 0;
  const FxSlot* space = s.effects.find(Fx::Harmattan);
  if (!space) s.spaceSend = 0;
  if (space && space->p[harmattan::kParams] == 0) {
    ownSpace_ = index;
    spaces_[kOwnSpace].set(space->p);
    spaceOn_[kOwnSpace] = true;
  } else if (ownSpace_ == index) {
    ownSpace_ = -1;
    spaceOn_[kOwnSpace] = false;
    spaces_[kOwnSpace].clear();
  }
}

void Engine::setSpace(int slot, const float* p, float gain) {
  if (slot < 0 || slot >= kOwnSpace || !std::isfinite(gain)) return;
  spaces_[size_t(slot)].set(p);
  spaceGain_[slot] = std::min(4.f, std::max(0.f, gain));
  if (!spaceOn_[slot]) spaceGainNow_[slot] = spaceGain_[slot];
  spaceOn_[slot] = true;
}

void Engine::removeSpace(int slot) {
  if (slot < 0 || slot >= kOwnSpace || !spaceOn_[slot]) return;
  spaceOn_[slot] = false;
  spaces_[size_t(slot)].clear();
}

void Engine::setReverb(float seconds, float damping, float predelayMs) {
  if (!std::isfinite(seconds + damping + predelayMs)) return;
  reverbSeconds_ = std::min(8.f, std::max(0.1f, seconds));
  reverb_.set(reverbSeconds_, std::min(0.95f, std::max(0.f, damping)));
  predelaySamples_ = int(std::min(150.f, std::max(0.f, predelayMs)) * kRate / 1000);
}

void Engine::setMaster(const Master& m) {
  const LastBusStop::Settings& in = m.limit;
  if (!std::isfinite(in.pushDb + in.ceilingDb + in.releaseMs + in.lookMs + in.punch + in.width +
                     m.width + m.lowsDb + m.airDb))
    return;
  LastBusStop::Settings s = in;
  s.pushDb = std::min(24.f, std::max(0.f, in.pushDb));
  s.ceilingDb = std::min(-1.f, std::max(-24.f, in.ceilingDb));
  s.releaseMs = in.releaseMs <= 0 ? 0.f : std::min(1000.f, std::max(10.f, in.releaseMs));
  s.lookMs = std::min(10.f, std::max(1.f, in.lookMs));
  s.punch = std::min(1.f, std::max(0.f, in.punch));
  s.width = std::min(1.f, std::max(0.f, in.width));
  s.style = std::min(int(LastBusStop::kStyles) - 1, std::max(0, in.style));
  bus_.set(s);
  limiter_.setCeilingDb(s.ceilingDb);
  width_ = std::min(2.f, std::max(0.f, m.width));
  lowsDb_ = std::min(6.f, std::max(-6.f, m.lowsDb));
  airDb_ = std::min(6.f, std::max(-6.f, m.airDb));
}

void Engine::tone(float* left, float* right) {
  if (!toneRuns_ && width_ == 1 && lowsDb_ == 0 && airDb_ == 0) return;
  // A block at a time, small steps: nothing to hear in the change of the filters.
  const auto ease = [](float& now, float to) {
    now += 0.2f * (to - now);
    if (std::fabs(to - now) < 0.01f) now = to;
  };
  const float widthBefore = widthNow_;
  ease(lowsNow_, lowsDb_);
  ease(airNow_, airDb_);
  ease(widthNow_, width_);
  float* out[2] = {left, right};
  for (int ear = 0; ear < 2; ++ear) {
    lows_[ear].set(kRate, 120.f, lowsNow_, false);
    air_[ear].set(kRate, 8000.f, airNow_, true);
    for (int i = 0; i < kBlock; ++i) out[ear][i] = air_[ear].tick(lows_[ear].tick(out[ear][i] + 1e-18f));
  }
  for (int i = 0; i < kBlock; ++i) {
    const float w = widthBefore + (widthNow_ - widthBefore) * float(i + 1) / kBlock;
    const float mid = 0.5f * (left[i] + right[i]), side = 0.5f * w * (left[i] - right[i]);
    left[i] = mid + side;
    right[i] = mid - side;
  }
  toneRuns_ = lowsNow_ != 0 || airNow_ != 0 || widthNow_ != 1;
  if (!toneRuns_)
    for (int ear = 0; ear < 2; ++ear) lows_[ear].s1 = lows_[ear].s2 = air_[ear].s1 = air_[ear].s2 = 0;
}

void Engine::heard(float azimuth, float energy) {
  const int at = int(std::floor(azimuth * (kSectors / (2 * kPi)) + 0.5f)) % kSectors;
  mix().sectors[(at + kSectors) % kSectors] += energy;
}

// What a sound's speaker gains come to as a stereo fold-down (ITU-R BS.775, the heights taken as
// the surrounds are), against what they were. Each point of the sound adds by power.
float Engine::foldedLevel(const Source& s) const {
  double whole = 0, folded = 0;
  for (int point = 0; point < kPoints; ++point) {
    double left = 0, right = 0;
    for (int k = 0; k < SpeakerPanner::kSpeakers; ++k) {
      const double g = s.now.speaker[point][k];
      if (g == 0) continue;
      whole += g * g;
      const SpeakerPanner::Point& at = SpeakerPanner::speaker(k);
      const bool middle = at.azimuth == 0 || std::fabs(at.azimuth) == 180;
      const bool front = at.elevation == 0 && std::fabs(at.azimuth) <= 60;
      const double share = middle ? (at.azimuth == 0 ? std::sqrt(0.5) : 0.5) : front ? 1 : std::sqrt(0.5);
      if (middle || at.azimuth > 0) left += share * g;
      if (middle || at.azimuth < 0) right += share * g;
    }
    folded += left * left + right * right;
  }
  if (whole <= 1e-12) return 0;
  return float(10 * std::log10(std::max(folded / whole, 1e-6)));
}

void Engine::takeReadings(float* out) {
  out[0] = bus_.takeReduction();
  const double power = std::sqrt(ears_[1] * ears_[2]);
  out[1] = power > 1e-9 ? float(std::max(0.0, std::min(1.0, ears_[0] / power))) : -1.f;
  for (int i = 0; i < kSectors; ++i) {
    out[2 + i] = heardBlocks_ ? mix().sectors[i] / float(heardBlocks_ * kBlock) : 0.f;
    mix().sectors[i] = 0;
  }
  const auto floored = [](double db) { return float(db > -200 ? db : -200); };
  out[kLoudness] = floored(live_.shortTerm());
  out[kLoudness + 1] = floored(live_.running());
  out[kLoudness + 2] = float(live_.range());
  const SpeakerPanner::Set& set = SpeakerPanner::set(layout_);
  for (int c = 0; c < SpeakerPanner::kChannels; ++c) {
    const int k = c < set.count ? set.point[c] : -1;
    out[kSpeakerLevels + c] =
        floored(k < 0 || !heardBlocks_ ? -200 : 10 * std::log10(speakerEnergy_[k] / float(heardBlocks_ * kBlock) + 1e-30));
  }
  for (int i = 0; i < kMaxSources; ++i)
    out[kFold + i] = bySpeakers() && sources_[i].active ? foldedLevel(sources_[i]) : 0.f;
  std::fill_n(speakerEnergy_, SpeakerPanner::kSpeakers, 0.f);
  heardBlocks_ = 0;
}

void Engine::findLeads() {
  std::fill_n(keyBlocks_, kMaxSources, -1);
  early_.resize(kMaxSources);
  for (int i = 0; i < kMaxSources; ++i) {
    const FxSlot* give = sources_[i].active ? sources_[i].effects.find(Fx::GiveWay) : nullptr;
    if (!give) continue;
    const int lead = int(give->p[giveway::kLead]);
    if (lead >= 0 && lead < kMaxSources && lead != i)
      keyBlocks_[lead] = std::max(keyBlocks_[lead], giveway::blocksFor(give->p[giveway::kIn]));
  }
}

void Engine::pushKey(int index) {
  if (index < 0 || index >= kMaxSources) return;
  const Source& s = sources_[index];
  float most = 0;
  for (int c = 0; s.active && c < s.channels; ++c) {
    float energy = 0;
    for (int i = 0; i < kBlock; ++i) energy += s.key[c][i] * s.key[c][i];
    most = std::max(most, energy);
  }
  const float level = std::sqrt(most / float(kBlock)) * s.params.gain;
  keys_[index].push(level < 1e4f ? level : 0.f);
}

void Engine::take(const Source& s, float in[2][kBlock], int count) {
  for (int c = 0; c < s.channels; ++c)
    for (int i = 0; i < count; ++i) {
      // The tiny offset keeps fading filter states out of the denormal range, where some
      // processors run many times slower.
      in[c][i] = (std::fabs(s.in[c][i]) < 1e4f ? s.in[c][i] : 0.f) + 1e-18f;
    }
}

void Engine::runInserts(int index, int count) {
  Source& s = sources_[index];
  if (!s.active || count <= 0) return;
  count = std::min(count, int(kBlock));
  float in[2][kBlock];
  take(s, in, count);
  float* channels[2] = {in[0], in[1]};
  s.effects.process(channels, s.channels, count, factor_, tables_, nullptr, s.time);
  s.time += count;
  for (int c = 0; c < s.channels; ++c) std::copy_n(in[c], count, s.in[c]);
}

void Engine::runInsertChain(Source& s, int index) {
  take(s, s.processed, kBlock);
  float* channels[2] = {s.processed[0], s.processed[1]};
  s.effects.process(channels, s.channels, kBlock, factor_, tables_, index == tapped_ ? &tap_ : nullptr, s.time);
  s.time += kBlock;
}

// Each group's detector hears its sounds together at their levels, before any of them is placed.
void Engine::hearGroups() {
  bool heard[kMaxSources] = {};
  for (int i = 0; i < kMaxSources; ++i) {
    const FxSlot* slot = sources_[i].active ? sources_[i].effects.find(Fx::Mainland) : nullptr;
    if (!slot) continue;
    const int group = int(slot->p[mainland::kGroup]);
    if (group < 0 || group >= kMaxSources || heard[group]) continue;
    heard[group] = true;
    mainland::Settings settings;
    settings.set(slot->p);
    float sum[2][kBlock] = {};
    for (int j = i; j < kMaxSources; ++j) {
      const Source& member = sources_[j];
      const FxSlot* theirs = member.active ? member.effects.find(Fx::Mainland) : nullptr;
      if (!theirs || int(theirs->p[mainland::kGroup]) != group) continue;
      const float gain = member.params.gain;
      for (int c = 0; c < 2; ++c) {
        const float* x = member.processed[member.channels == 2 ? c : 0];
        for (int k = 0; k < kBlock; ++k) sum[c][k] += gain * x[k];
      }
    }
    groups_[group].process(sum[0], sum[1], settings, groupReduction_[group], kBlock);
  }
  for (int g = 0; g < kMaxSources; ++g)
    if (!heard[g]) groups_[g].clear();
}

void Engine::glue(Source& s, float in[2][kBlock]) {
  const FxSlot* slot = s.effects.find(Fx::Mainland);
  if (!slot) {
    s.detector.clear();
    s.glueOn = 0;
    return;
  }
  const int group = int(slot->p[mainland::kGroup]);
  if (group < 0 || group >= kMaxSources) return;
  mainland::Settings settings;
  settings.set(slot->p);
  // Its own detector runs only when the sound is turned towards it.
  float own[kBlock] = {};
  if (settings.own > 0) {
    float heard[2][kBlock];
    for (int c = 0; c < 2; ++c)
      for (int k = 0; k < kBlock; ++k) heard[c][k] = s.params.gain * in[s.channels == 2 ? c : 0][k];
    s.detector.process(heard[0], heard[1], settings, own, kBlock);
  } else {
    s.detector.clear();
  }
  const float on = slot->on ? 1.f : 0.f;
  if (s.fresh) s.glueOn = on, s.glueMix = settings.mix, s.glueMakeUp = settings.makeUp;
  for (int k = 0; k < kBlock; ++k) {
    const float t = float(k + 1) / kBlock;
    const float reduction = groupReduction_[group][k] + settings.own * (own[k] - groupReduction_[group][k]);
    const float mix = s.glueMix + t * (settings.mix - s.glueMix);
    const float makeUp = s.glueMakeUp + t * (settings.makeUp - s.glueMakeUp);
    const float gain = 1 + mix * (std::exp(-0.11512925f * reduction) * makeUp - 1);   // dB to gain
    const float wet = s.glueOn + t * (on - s.glueOn);
    for (int c = 0; c < s.channels; ++c) in[c][k] *= 1 + wet * (gain - 1);
    if (slot->on) {
      s.turnedDown[0] = std::max(s.turnedDown[0], groupReduction_[group][k]);
      s.turnedDown[1] = std::max(s.turnedDown[1], reduction);
    }
  }
  s.glueOn = on;
  s.glueMix = settings.mix;
  s.glueMakeUp = settings.makeUp;
}

void Engine::setPath(int index, const PathPoint* points, int count, bool through) {
  Source& s = sources_[index];
  count = std::min(count, kMaxPathPoints);
  int kept = 0;
  for (int i = 0; i < count; ++i) {
    const PathPoint& p = points[i];
    // Points that are not numbers or do not move forward in time would break the curve.
    if (!std::isfinite(p.t + p.x + p.y + p.z) || (kept && p.t <= s.path[kept - 1].t)) continue;
    s.path[kept++] = p;
  }
  s.pathCount = kept;
  s.pathThrough = through;
}

void Engine::clear(Source& s) {
  release(s);
  early_[size_t(&s - sources_.data())].clear();
  s.tailSend = 0;
  s.fresh = true;
  s.air[0] = s.air[1] = 0;
  std::fill(s.farAir, s.farAir + kPoints, 0.f);
  std::fill(s.bodyLow, s.bodyLow + kPoints, 0.f);
  std::fill(s.nearLow, s.nearLow + kPoints, 0.f);
  for (auto& near : s.near) near[0] = near[1] = 1, near[2] = near[3] = 0;
  s.bodyNow = 1;
  s.delayNow = -1;
  if (s.doppler >= 0)
    for (auto& line : dopplers_[size_t(s.doppler)].line) line.clear();
  s.now = {};
  s.reflections.clear();
  for (auto& side : s.decor)
    for (auto& ap : side) ap.line.clear();
  s.effects.clear();
  s.time = 0;
  if (s.fanUnit >= 0) fans_[s.fanUnit].clear();
  if (s.trioUnit >= 0) trios_[s.trioUnit].clear();
  if (s.delayUnit >= 0) {
    releaseEchoes(s.delayUnit);
    delays_[s.delayUnit].clear();
  }
  s.delayIn = s.send = 0;
  s.spaceSend = 0;
  s.spaceSlot = -1;
  s.echoing = false;
  for (auto& r : s.reflectors) r.clear();
  for (auto& e : s.echo) std::fill(e, e + kField, 0.f);
  for (auto& d : s.dip) d.s1 = d.s2 = 0;
  s.follower.clear();
  std::fill(&s.key[0][0], &s.key[0][0] + 2 * kBlock, 0.f);
  s.detector.clear();
  s.turnedDown[0] = s.turnedDown[1] = 0;
}

void Engine::reset() {
  for (auto& s : sources_) {
    clear(s);
    std::fill(&s.in[0][0], &s.in[0][0] + 2 * kBlock, 0.f);
  }
  direct_.reset();
  room_.reset();
  std::fill(&lateIn_[0][0], &lateIn_[0][0] + 2 * kBlock, 0.f);
  voices_.reset();
  for (auto& unit : echoPoints_)
    for (auto& e : unit) e = {};
  mix().overflow = 0;
  for (auto& key : keys_) key.clear();
  for (auto& group : groups_) group.clear();
  std::fill(levels_, levels_ + kLevels, 0.f);
  for (int i = 0; i < SpeakerPanner::kSpeakers; ++i) speakerQuiet_[i] = Head::kParts + 1;
  bus_.reset();
  limiter_.reset();
  for (int ear = 0; ear < 2; ++ear) lows_[ear].s1 = lows_[ear].s2 = air_[ear].s1 = air_[ear].s2 = 0;
  lowsNow_ = lowsDb_;
  airNow_ = airDb_;
  widthNow_ = width_;
  toneRuns_ = lowsDb_ != 0 || airDb_ != 0 || width_ != 1;
  std::fill(mix().sectors, mix().sectors + kSectors, 0.f);
  heardBlocks_ = 0;
  ears_[0] = ears_[1] = ears_[2] = 0;
  dryDelay_[0].clear();
  dryDelay_[1].clear();
  reverb_.clear();
  predelay_.clear();
  tail_.clear();
  if (diffuse_) diffuse_->clear();
  for (auto& e : early_) e.clear();
  std::fill(dull_, dull_ + 2 * environment::kDirections, 0.f);
  std::fill(earlyQuiet_, earlyQuiet_ + environment::kDirections, Head::kParts + 1);
  quietReverb_ = 1 << 30;
  for (auto& room : spaces_) room.clear();
  std::fill(&echoTone_[0][0], &echoTone_[0][0] + kSpaces * harmattan::kDirections, 0.f);
  std::copy(spaceGain_, spaceGain_ + kSpaces, spaceGainNow_);
  live_.restart();
  peakLeft_ = TruePeak();
  peakRight_ = TruePeak();
  for (auto& section : bassSections_) section = {};
  bassQuiet_ = 64;
  resetPending_ = true;
}

void Engine::addField(const float* signal, float now[kField], const float target[kField],
                      float bus[kField][kBlock]) {
  bool silent = true;
  for (int h = 0; h < kField; ++h) silent = silent && now[h] == 0 && target[h] == 0;
  if (silent) return;
  float* out[kField];
  for (int h = 0; h < kField; ++h) out[h] = bus[h];
  addToBus(signal, kBlock, now, target, out);
}

void Engine::addGlide(const float* signal, float& now, float target, float* out) {
  if (now == 0 && target == 0) return;
  const float step = (target - now) / kBlock;
  for (int i = 0; i < kBlock; ++i) out[i] += signal[i] * (now + step * float(i + 1));
  now = target;
}

// The speakers' shares for one point of a sound placed in the room. A size is costly to work
// out, so what was found is kept while the sound stays where it is.
void Engine::roomShares(Source& s, int point, const float place[3], float out[SpeakerPanner::kSpeakers]) {
  const allocentric::Position at = {place[0], place[1], place[2]};
  const int layout = int(placedIn());
  if (s.size <= 0) return panner_.room(placedIn(), at, 0, s.snap, s.zones, out);
  Source::Sized& kept = s.sized[point];
  if (kept.size != s.size || kept.snap != s.snap || kept.zones != s.zones || kept.layout != layout ||
      std::fabs(kept.place[0] - place[0]) + std::fabs(kept.place[1] - place[1]) + std::fabs(kept.place[2] - place[2]) > 0.004f) {
    panner_.room(placedIn(), at, s.size, s.snap, s.zones, kept.share);
    std::copy_n(place, 3, kept.place);
    kept.size = s.size;
    kept.snap = s.snap;
    kept.zones = s.zones;
    kept.layout = layout;
  }
  std::copy_n(kept.share, SpeakerPanner::kSpeakers, out);
}

void Engine::render(Source& s, int index) {
  const SourceParams& p = s.params;
  float want[3] = {p.distance * std::cos(p.azimuth) * std::cos(p.elevation),
                   p.distance * std::sin(p.azimuth) * std::cos(p.elevation),
                   p.distance * std::sin(p.elevation)};
  if (s.pathCount) pathAt(s.path, s.pathCount, time_, s.pathThrough, want);
  // A sound that starts playing begins where it is put. One added mid-play fades in.
  const bool jump = s.fresh;
  const float posStep = jump ? 1.f : smoothing(kPositionSeconds);
  const float modeStep = jump ? 1.f : smoothing(kModeSeconds);
  for (int i = 0; i < 3; ++i) s.pos[i] += posStep * (want[i] - s.pos[i]);
  for (int m = 0; m < 4; ++m) {
    const float to = int(p.mode) == m ? 1.f : 0.f;
    s.mix[m] += modeStep * (to - s.mix[m]);
    if (std::fabs(to - s.mix[m]) < 1e-3f) s.mix[m] = to;
  }
  const float widen = s.channels == 1 ? std::min(1.f, std::max(0.f, p.width / kFullWidth)) : 0.f;
  s.wide += modeStep * (widen - s.wide);
  if (std::fabs(widen - s.wide) < 1e-3f) s.wide = widen;

  // How far Give Way has this sound giving way just now.
  const FxSlot* give = s.effects.find(Fx::GiveWay);
  const int lead = int(s.giveWay[giveway::kLead]);
  const bool listening = give && give->on && lead >= 0 && lead < kMaxSources && lead != index &&
                         sources_[lead].active && keyBlocks_[lead] >= 0;
  float set[giveway::kParams];
  for (int k = 0; k < giveway::kParams; ++k) set[k] = giveway::kept(k, s.giveWay[k]);
  float yield = 0;
  if (give || s.follower.amount() > 0) {
    const int ahead = giveway::blocksFor(set[giveway::kIn]);
    const float level = listening ? keys_[lead].level(keyBlocks_[lead] - ahead, ahead) : 0.f;
    yield = s.follower.step(level, set[giveway::kSense], set[giveway::kHold], set[giveway::kIn], set[giveway::kBack],
                            listening);
  }

  const float flat = std::hypot(s.pos[0], s.pos[1]);
  const float elevation = std::atan2(s.pos[2], flat);
  const float distance = std::hypot(flat, s.pos[2]);
  // In the room box, nothing about the level or the air changes with distance.
  const float near = inBox(s) ? 1.f : std::max(distance, 0.5f);
  const float dryMix = s.mix[int(Mode::Dry)], nearMix = s.mix[int(Mode::Near)];
  const float roomMix = s.mix[int(Mode::Room)], farMix = s.mix[int(Mode::Far)];
  const float roomShare = std::max(0.f, p.room) * (kNearRoom * nearMix + roomMix + kFarRoom * farMix);
  const float wide = dryMix < 1 ? s.wide : 0.f;
  const bool stereo = s.channels == 2;
  const float directShare = shortFilters_ ? 1.f : kAmbientDirectGain;
  const bool placed = inEnvironment();
  // In an environment the reflections and the tail are its own, not the measured room's.
  const float tailShare = shortFilters_ || placed ? 0.f : 1.f;

  // Air: only past 5 m, fading in over the next metre so there is no step.
  float signal[kPoints][kBlock] = {};
  const float airFrom = inBox(s) ? 1.f : distance;
  const float cutoff = 20000.f * (5.f / std::max(airFrom, 5.f)) * (5.f / std::max(airFrom, 5.f));
  const float a = 1.f - std::exp(-2.f * kPi * cutoff / kRate);
  const float wet = std::min(1.f, std::max(0.f, airFrom - 5.f));
  float in[2][kBlock];
  std::copy_n(&s.processed[0][0], 2 * kBlock, &in[0][0]);
  glue(s, in);
  if (yield > 0 && set[giveway::kDip] < 0) {
    for (int c = 0; c < s.channels; ++c) {
      s.dip[c].set(kRate, set[giveway::kPitch], giveway::kDipQ, set[giveway::kDip] * yield);
      for (int i = 0; i < kBlock; ++i) in[c][i] = s.dip[c].tick(in[c][i]);
    }
  } else {
    for (auto& d : s.dip) d.s1 = d.s2 = 0;
  }
  for (int c = 0; c < s.channels; ++c)
    for (int i = 0; i < kBlock; ++i) {
      s.air[c] += a * (in[c][i] - s.air[c]);
      signal[c][i] = in[c][i] + wet * (s.air[c] - in[c][i]);
    }
  if (s.doppler >= 0) {
    // The sound arrives as long after it was made as it takes to cross the distance.
    const float target = distance * float(kRate / body::kSound);
    const float from = s.delayNow < 0 ? target : s.delayNow;
    for (int c = 0; c < s.channels; ++c) {
      DelayLine<2048>& line = dopplers_[size_t(s.doppler)].line[c];
      for (int i = 0; i < kBlock; ++i) {
        line.push(signal[c][i]);
        const float delay = from + (target - from) * float(i + 1) / kBlock;
        const int whole = int(delay);
        const float part = delay - float(whole);
        signal[c][i] = line.read(whole) + part * (line.read(whole + 1) - line.read(whole));
      }
    }
    s.delayNow = target;
  }
  // A sound with its own Harmattan, or with Eko turned past halfway, is blended with it.
  const FxSlot* room = s.effects.find(Fx::Harmattan);
  const FxSlot* delay = s.delayUnit >= 0 ? s.effects.find(Fx::Delay) : nullptr;
  const float blended = (ownSpace_ == index && room && room->on ? spaces_[kOwnSpace].dryLevel() : 1.f) *
                        (delay && delay->on ? std::min(1.f, 2.f - 2.f * std::min(1.f, std::max(0.f, delay->p[2]))) : 1.f);
  // Where the sound goes and how loud, for a given amount of speech.
  struct Aim {
    Gains gains = {};
    float azimuth = 0, fader = 0;
    float at[kPoints] = {};   // each point's azimuth
    PlaceGains<owambe::kPoints> fan = {};
    float whole = 0;
    PlaceGains<keke::kVoices> trio = {};
    float ears[keke::kVoices][2] = {};
    float room[kPoints][3] = {};   // each point's place in a room box: ADM's X, Y and Z
  };
  // With a head, a freely placed point has a voice of its own, and a speaker layout is heard as
  // fixed voices where its speakers stand.
  const bool own = heads() && !bySpeakers();
  const bool speakers = bySpeakers();
  Fan* fan = s.fanUnit >= 0 ? &fans_[s.fanUnit] : nullptr;
  const FxSlot* fanSlot = fan ? s.effects.find(Fx::Owambe) : nullptr;
  if (fan) tune(*fan, fanSlot);
  // With every width and Lift at nothing it is at rest, and the sound goes as it would without it.
  const bool fanned = fanSlot && fanSlot->on &&
                      (fan->lift > 0 || std::any_of(fan->width, fan->width + owambe::kBands, [](float w) { return w > 0; }));
  Trio* trio = s.trioUnit >= 0 ? &trios_[s.trioUnit] : nullptr;
  const FxSlot* trioSlot = trio ? s.effects.find(Fx::Keke) : nullptr;
  if (trio) {
    // Off, or taken off, it blends away to nothing.
    if (trioSlot) std::copy_n(trioSlot->p, keke::kParams, trio->set);
    float p[keke::kParams];
    std::copy_n(trio->set, keke::kParams, p);
    if (!trioSlot || !trioSlot->on) p[keke::kBlend] = 0;
    trio->dsp.set(p);
  }
  const bool sent = speakers && s.sendCount > 0 && layout_ != Layout::Free;
  auto aimFor = [&](float amount) {
    Aim aim;
    Gains& to = aim.gains;
    const float gain = p.gain * (amount > 0 ? dbToGain(set[giveway::kDown] * amount) : 1.f);
    const float level = gain * blended * (p.lockLevel ? 1.f : 1.f / near);
    const float roomLevel = gain * blended * s.radiated * (p.lockLevel ? std::sqrt(near) : 1.f / std::sqrt(near));
    float azimuth = std::atan2(s.pos[1], s.pos[0]) + s.effects.wander();
    float spread = p.width;
    const float aside = set[giveway::kAside] * kPi / 180;
    if (aside > 0 && amount > 0 && lead >= 0 && lead < kMaxSources) {
      const Source& voice = sources_[lead];
      const float from = std::remainder(azimuth - std::atan2(voice.pos[1], voice.pos[0]), 2 * kPi);
      // Sounds near the lead move furthest; one right opposite it not at all.
      const float push = aside * amount * (1 - std::fabs(from) / kPi);
      if (std::fabs(from) > 0.09f) azimuth += from > 0 ? push : -push;
      else if (stereo || wide > 0) spread += 2 * push;
      else azimuth += index % 2 ? push : -push;
    }
    aim.azimuth = azimuth;
    aim.fader = gain;

    auto place = [&](int point, float offset, float directGain, float roomGain) {
      float g[kField], share[SpeakerPanner::kSpeakers];
      if (inBox(s)) {
        // A side of a stereo or widened sound stands to the left or right of its place; what
        // turns the sound (Give Way, wander) turns that about the listener.
        const float turn = azimuth - std::atan2(s.pos[1], s.pos[0]);
        const allocentric::Position in = allocentric::fromMetres(s.pos[0], s.pos[1], s.pos[2]);
        const float left = float(-in.x) + offset * 2 / kPi;
        const float front = float(in.y) * std::cos(turn) - left * std::sin(turn);
        const float across = float(in.y) * std::sin(turn) + left * std::cos(turn);
        float* at = aim.room[point];
        at[0] = std::min(1.f, std::max(-1.f, -across));
        at[1] = std::min(1.f, std::max(-1.f, front));
        at[2] = float(in.z);
        roomShares(s, point, at, share);
        panner_.field(share, g);
      } else {
        panner_.encode(placedIn(), azimuth + offset, elevation, g);
        if (speakers) panner_.speakers(placedIn(), azimuth + offset, elevation, share);
      }
      const bool voiced = own && !s.points[point].field;
      for (int h = 0; h < kField; ++h) {
        to.direct[point][h] = voiced || speakers ? 0.f : g[h] * directGain;
        to.room[point][h] = g[h] * roomGain;
      }
      to.head[point] = voiced ? directGain : 0.f;
      to.seen[point] = directGain;
      if (speakers)
        for (int k = 0; k < SpeakerPanner::kSpeakers; ++k) to.speaker[point][k] = share[k] * directGain;
      aim.at[point] = azimuth + offset;
    };
    const float side = std::sin(azimuth) * std::cos(elevation);   // +1 hard left, -1 hard right
    const float directGain = level * (nearMix + (roomMix + farMix) * directShare);
    const float tail = roomLevel * roomShare * tailShare;
    // With Owambe on, the direct sound is heard from its points instead. The room still hears
    // the sound from where it is.
    const float plain = fanned && !sent ? 0.f : directGain;
    if (stereo) {
      place(0, 0.5f * spread, plain, tail);
      place(1, -0.5f * spread, plain, tail);
      to.dry[0][0] = level * dryMix * std::min(1.f, 1.f + side);
      to.dry[1][1] = level * dryMix * std::min(1.f, 1.f - side);
    } else {
      place(0, 0, plain * (1 - wide), tail * (1 - wide));
      const float half = std::sqrt(0.5f) * wide;   // two copies, same total power as one
      place(2, 0.5f * spread, plain * half, tail * half);
      place(3, -0.5f * spread, plain * half, tail * half);
      const float theta = (1.f - side) * kPi / 4;
      to.dry[0][0] = level * dryMix * std::cos(theta);
      to.dry[0][1] = level * dryMix * std::sin(theta);
    }
    if (sent) {
      // It comes from the speakers chosen and nowhere else; the room still hears where it stands.
      for (int point = 0; point < kPoints; ++point) {
        if (point < s.channels) sendTo(s, point, gain * blended, to.speaker[point]);
        else std::fill_n(to.speaker[point], SpeakerPanner::kSpeakers, 0.f);
        to.seen[point] = point < s.channels ? gain * blended : 0.f;
      }
      std::fill_n(&to.dry[0][0], 4, 0.f);
    }
    to.reflection = placed ? 0.f : roomLevel * roomShare * kReflectionLevel;
    for (int p = 0; fan && p < owambe::kPoints; ++p) {
      const int band = p ? (p - 1) / 2 : 0;
      const float side = p == 0 ? 0.f : (p - 1) % 2 ? -1.f : 1.f;
      const float around = azimuth + side * 0.5f * (fan->width[band] + spread);
      const float up = p == 0 ? elevation
                              : std::min(kPi / 2, std::max(-kPi / 2, elevation + fan->lift * float(band) / float(owambe::kBands - 1)));
      // The two sides of a mono band add up to it where they are alike, and to its power where
      // the blur has made them unlike.
      const float level = p == 0 || stereo ? 1.f : 0.5f * (1 + 0.414f * fan->amount[band]);
      aimPoint(s, fan->placed, aim.fan, p, around, up, fanned ? directGain * level : 0.f);
    }
    for (int v = 0; trio && v < keke::kVoices; ++v) {
      // Keke's voices stand either side of the sound and on it.
      const float around = azimuth + float(v - 1) * trio->dsp.orbit();
      aimPoint(s, trio->placed, aim.trio, v, around, elevation, directGain);
      const float theta = (1.f - std::sin(around) * std::cos(elevation)) * kPi / 4;
      aim.ears[v][0] = level * dryMix * std::cos(theta);
      aim.ears[v][1] = level * dryMix * std::sin(theta);
    }
    aim.whole = fanned && !sent ? directGain : 0.f;
    return aim;
  };
  Aim now = aimFor(yield);
  // A point that starts to sound takes a voice. When none is free it joins the field, and stays
  // there until it has been silent.
  bool refused = false;
  for (int i = 0; i < kPoints; ++i) {
    Point& point = s.points[i];
    const bool sounding = now.gains.head[i] != 0;
    if (own && sounding && point.voice < 0) {
      point.voice = voices_.take();
      if (point.voice < 0) point.field = refused = true;
    }
    if (point.field) {
      const bool silent = now.gains.head[i] == 0 &&
                          std::all_of(now.gains.direct[i], now.gains.direct[i] + kField, [](float v) { return v == 0; }) &&
                          std::all_of(s.now.direct[i], s.now.direct[i] + kField, [](float v) { return v == 0; });
      if (silent) point.field = false;
    }
  }
  if (fan) refused = claim(fan->placed, now.fan) || refused;
  if (trio) refused = claim(trio->placed, now.trio) || refused;
  if (refused) now = aimFor(yield);
  const Gains& to = now.gains;
  // A render starts as playback does, from silence, where nobody has spoken yet.
  const bool starting = jump && resetPending_;
  const Aim before = starting && yield > 0 ? aimFor(0) : now;
  if (starting) {
    s.now = before.gains;
    if (fan) {
      fan->placed.now = before.fan;
      fan->whole = before.whole;
    }
    if (trio) {
      trio->placed.now = before.trio;
      std::copy_n(&before.ears[0][0], keke::kVoices * 2, &trio->ears[0][0]);
    }
  }


  // Keke takes what it moves out of the sound where it is, and gives its three voices.
  float moving[keke::kVoices][kBlock] = {};
  float stays[kPoints][kBlock] = {};
  if (trio) {
    const float* in[2] = {signal[0], signal[1]};
    trio->dsp.process(in, s.channels, moving, stays);
  }
  const float (*dry)[kBlock] = trio ? stays : signal;

  // The widened copies are made for as long as anything still hears them.
  const bool copies = !stereo && (wide > 0 || s.now.direct[2][0] != 0 || s.now.room[2][0] != 0 || s.now.head[2] != 0);
  if (copies) {
    for (int sideIndex = 0; sideIndex < 2; ++sideIndex)
      for (int i = 0; i < kBlock; ++i) {
        float v = dry[0][i];
        for (auto& ap : s.decor[sideIndex]) v = ap.tick(v);
        signal[2 + sideIndex][i] = v;
      }
  }

  // Far: the direct sound alone loses treble as at twice the distance. Reflections, the room
  // and the sends keep what `signal` holds.
  float farSignal[kPoints][kBlock];
  const float (*direct)[kBlock] = signal;
  if (trio) {
    for (int v = 2; v < kPoints; ++v) std::copy_n(signal[v], kBlock, stays[v]);
    direct = stays;
  }
  if (farMix > 0) {
    const float twice = 2 * airFrom;
    const float farCutoff = 20000.f * (5.f / std::max(twice, 5.f)) * (5.f / std::max(twice, 5.f));
    const float farStep = 1.f - std::exp(-2.f * kPi * farCutoff / kRate);
    const float farWet = farMix * std::min(1.f, std::max(0.f, twice - 5.f));
    for (int v = 0; v < kPoints; ++v)
      for (int i = 0; i < kBlock; ++i) {
        const float x = (trio ? stays : signal)[v][i];
        s.farAir[v] += farStep * (x + 1e-18f - s.farAir[v]);
        farSignal[v][i] = x + farWet * (s.farAir[v] - x);
      }
    direct = farSignal;
  }

  // Turned away or with something in the way, the direct sound loses level and treble.
  float bodied[kPoints][kBlock];
  const float away = body::turnedAway(s.facing, s.opening);
  const float level = body::facingGain(s.facing, s.opening) * dbToGain(-12 * s.muffle);
  if (level != 1 || s.bodyNow != 1) {
    const float levelFrom = s.fresh ? level : s.bodyNow;
    const float cutoff = 20000 * std::min(std::pow(body::kBackCutoff / 20000, away), std::pow(500.f / 20000, s.muffle));
    const float step = 1.f - std::exp(-2.f * kPi * cutoff / kRate);
    const float dulled = std::min(1.f, 4 * std::max(away, s.muffle));
    for (int v = 0; v < kPoints; ++v)
      for (int i = 0; i < kBlock; ++i) {
        const float x = direct[v][i];
        s.bodyLow[v] += step * (x + 1e-18f - s.bodyLow[v]);
        bodied[v][i] = (x + dulled * (s.bodyLow[v] - x)) * (levelFrom + (level - levelFrom) * float(i + 1) / kBlock);
      }
    s.bodyNow = level;
    direct = bodied;
  }

  const bool close = s.nearHead && own && !inBox(s) && distance < body::kNearField;
  for (int v = 0; v < kPoints; ++v) {
    // Points that are silent now and were silent before have no signal written and are skipped.
    addField(direct[v], s.now.direct[v], to.direct[v], mix().directBus);
    addField(signal[v], s.now.room[v], to.room[v], mix().roomBus);
    float* near = s.near[v];
    if (close || near[0] != 1 || near[1] != 1 || near[2] != 0 || near[3] != 0 || s.side[v].voice >= 0) {
      // High and low gains of what the ears share, then of half their difference.
      float want[4] = {1, 1, 0, 0};
      if (close) {
        const float toLeft = std::cos(elevation) * std::sin(now.at[v]);
        float low[2], high[2];
        for (int ear = 0; ear < 2; ++ear)
          nearHead_.gains(distance, std::acos(std::min(1.f, std::max(-1.f, ear ? -toLeft : toLeft))), low[ear], high[ear]);
        want[0] = (high[0] + high[1]) / 2;
        want[1] = (low[0] + low[1]) / 2;
        want[2] = (high[0] - high[1]) / 2;
        want[3] = (low[0] - low[1]) / 2;
      }
      float from[4];
      std::copy_n(s.fresh ? want : near, 4, from);
      std::copy_n(want, 4, near);
      const float corner = 1.f - std::exp(-2.f * kPi * float(body::kCornerHz) / kRate);
      float shared[kBlock], apart[kBlock];
      bool differs = false;
      for (int i = 0; i < kBlock; ++i) {
        const float x = direct[v][i];
        s.nearLow[v] += corner * (x + 1e-18f - s.nearLow[v]);
        float g[4];
        for (int k = 0; k < 4; ++k) g[k] = from[k] + (want[k] - from[k]) * float(i + 1) / kBlock;
        shared[i] = g[0] * x + (g[1] - g[0]) * s.nearLow[v];
        apart[i] = g[2] * x + (g[3] - g[2]) * s.nearLow[v];
        differs |= g[2] != 0 || g[3] != 0;
      }
      renderVoice(s.points[v], shared, s.now.head[v], to.head[v], now.at[v], elevation);
      Point& side = s.side[v];
      if (side.voice < 0 && differs && s.points[v].voice >= 0) side.voice = voices_.take();
      if (side.voice >= 0) {
        // Kept for as long as its filters still ring, then given back.
        const bool ringing = differs && (s.now.head[v] != 0 || to.head[v] != 0);
        side.quiet = ringing ? 0 : side.quiet + 1;
        if (side.quiet > Head::kParts) {
          voices_.give(side.voice);
          side = Point();
        } else {
          float in[kBlock];
          for (int i = 0; i < kBlock; ++i)
            in[i] = apart[i] * (s.now.head[v] + (to.head[v] - s.now.head[v]) * float(i + 1) / kBlock);
          voices_.add(fft_, head_, side.voice, in, s.points[v].direction, -1);
        }
      }
    } else {
      renderVoice(s.points[v], direct[v], s.now.head[v], to.head[v], now.at[v], elevation);
    }
    s.now.head[v] = to.head[v];
    // An object is taken by itself, so the bed does not have it too.
    // A sent sound belongs to its speakers, so a file of objects has it in the bed.
    const bool object = feed_ == Feed::Objects && v < s.channels && !bedded_[index] && !sent;
    if (object) {
      const float target = to.seen[v];
      const float from = s.fresh ? target : s.objectLevel[v];
      for (int i = 0; i < kBlock; ++i)
        objectOut_[index][v][i] = direct[v][i] * (from + (target - from) * float(i + 1) / kBlock);
      s.objectLevel[v] = target;
      objectAt_[index][v][0] = std::remainder(now.at[v], 2 * kPi) * 180 / kPi;
      objectAt_[index][v][1] = elevation * 180 / kPi;
      objectAt_[index][v][2] = inBox(s) ? 1.f : 0.f;
      std::copy_n(now.room[v], 3, objectAt_[index][v] + 3);
    }
    const bool low = s.lowOnly && bySpeakers();
    for (int k = 0; !object && k < SpeakerPanner::kSpeakers; ++k) {
      float& level = s.now.speaker[v][k];
      const float target = to.speaker[v][k];
      if (level == 0 && target == 0) continue;
      mix().speakerFed[k] = true;
      addGlide(direct[v], level, low ? 0.f : target, mix().speakerBus[k]);
    }
    mix().overflow += s.points[v].field;
    if (to.seen[v] != 0) {
      float energy = 0;
      for (int i = 0; i < kBlock; ++i) energy += direct[v][i] * direct[v][i];
      heard(now.at[v], energy * to.seen[v] * to.seen[v]);
    }
  }
  // A song for headphones has no sends, but its file for speakers still has the low channel of a
  // mix it was made from.
  const float bass = bySpeakers() && (layout_ != Layout::Free || s.lowOnly) ? s.bass * aimFor(yield).fader : 0.f;
  const float bassFrom = s.fresh ? bass : s.bassNow;
  s.bassNow = bass;
  if (bass != 0 || bassFrom != 0) {
    const float each = stereo ? 0.5f : 1.f;
    for (int i = 0; i < kBlock; ++i) {
      const float x = (signal[0][i] + (stereo ? signal[1][i] : 0.f)) * each;
      mix().bassBus[i] += x * (bassFrom + (bass - bassFrom) * float(i + 1) / kBlock);
    }
    mix().bassFed = true;
  }
  if (fan) {
    renderFan(s, *fan, direct, now.fan, now.whole, now.azimuth);
    // Taken off, it keeps its unit until what it was sounding has died away.
    if (!fanSlot && fan->whole == 0 && quiet(fan->placed)) releaseFan(s);
  }
  for (int v = 0; trio && v < keke::kVoices; ++v) {
    soundPoint(trio->placed, v, moving[v], now.trio);
    for (int ear = 0; ear < 2; ++ear) addGlide(moving[v], trio->ears[v][ear], now.ears[v][ear], mix().dryBus[ear]);
  }
  if (trio && !trioSlot && !trio->dsp.blended() && quiet(trio->placed)) releaseTrio(s);
  const bool low = s.lowOnly && bySpeakers();
  for (int c = 0; c < s.channels; ++c)
    for (int ear = 0; ear < 2; ++ear) {
      addGlide(dry[c], s.now.dry[c][ear], low ? 0.f : to.dry[c][ear], mix().dryBus[ear]);
      if (to.dry[c][ear] != 0) {                             // a dry sound is heard at the ears
        float energy = 0;
        for (int i = 0; i < kBlock; ++i) energy += dry[c][i] * dry[c][i];
        heard(ear ? -kPi / 2 : kPi / 2, energy * to.dry[c][ear] * to.dry[c][ear]);
      }
    }
  float loudest = 0;
  for (int c = 0; c < s.channels; ++c)
    for (int i = 0; i < kBlock; ++i) loudest = std::max(loudest, std::fabs(signal[c][i]));
  levels_[index] = std::max(levels_[index], loudest * now.fader);

  // Two early reflections, from walls to the left and right.
  float reflected[2][kBlock];
  const int gap = reflectionGap(std::max(distance, 0.5f));
  const int gapBefore = jump ? gap : s.reflectionDelay;
  for (int i = 0; i < kBlock; ++i) {
    float mono = signal[0][i];
    if (stereo) mono = 0.5f * (mono + signal[1][i]);
    s.reflections.push(mono);
    // When the gap changes, fading between the two taps avoids a pitch bend.
    const float t = float(i + 1) / kBlock;
    for (int r = 0; r < 2; ++r) {
      const int scale = r == 0 ? 10 : 13;
      const float old = s.reflections.read(gapBefore * scale / 10);
      reflected[r][i] = old + t * (s.reflections.read(gap * scale / 10) - old);
    }
  }
  s.reflectionDelay = gap;
  // Every sound's reflections come from the same two walls, so each wall's are added up and
  // placed in the field once for all of them.
  if (s.now.reflection != 0 || to.reflection != 0) {
    for (int r = 0; r < 2; ++r) {
      float level = s.now.reflection;
      addGlide(reflected[r], level, to.reflection, mix().wallBus[r]);
    }
    mix().walls = true;
  }
  s.now.reflection = to.reflection;
  if (placed) {
    // A reflection's level falls with its own path and the tail is the same everywhere, so
    // neither takes the direct sound's distance, unless the level is locked to it.
    const float level = now.fader * blended * roomShare * (p.lockLevel ? near : 1.f);
    float mono[kBlock];
    for (int i = 0; i < kBlock; ++i) mono[i] = stereo ? 0.5f * (signal[0][i] + signal[1][i]) : signal[0][i];
    environment::Early& early = early_[size_t(index)];
    // As playback does, a render starts where nobody has given way yet and fades into it.
    const float far = second() ? tailShareAt(distance) : 1.f;
    const float target = second() ? earlyTarget(distance) : -1.f;
    const float* surfaces = second() ? given_ + 10 : nullptr;
    float send = s.tailSend;
    if (jump) {
      const float first = starting ? before.fader * blended * roomShare * (p.lockLevel ? near : 1.f) : level;
      send = first * far * s.tailShare;
      early.begin(space_, s.pos, first * s.earlyShare, target, surfaces);
    }
    early.aim(space_, s.pos, level * s.earlyShare, target, surfaces);
    if (!fixedResponse()) early.process(mono, mix().earlyBus, mix().earlyUsed);
    addGlide(mono, send, level * far * s.tailShare, mix().tailIn);
    s.tailSend = level * far * s.tailShare;
  }
  sends(s, signal, now.azimuth, elevation, distance, now.fader, starting ? before.fader : -1);
  space(s, index, signal, now.fader, p.lockLevel ? 1.f : 1.f / near, starting ? before.fader : -1);
  s.fresh = false;
}

// Feeds a point's voice with its sound at a level gliding across the block. A voice that has
// fallen silent is fed until its filters have emptied, and then handed back.
void Engine::renderVoice(Point& point, const float* signal, float now, float target, float azimuth,
                         float elevation, float right) {
  if (point.voice < 0) return;
  if (now == 0 && target == 0) {
    if (++point.quiet > Head::kParts) {
      voices_.give(point.voice);
      point.voice = -1;
      return;
    }
  } else {
    point.quiet = 0;
  }
  float in[kBlock];
  const float step = (target - now) / kBlock;
  for (int i = 0; i < kBlock; ++i) in[i] = signal[i] * (now + step * float(i + 1));
  // A silent voice stays where it was: its last direction is still ringing.
  if (target != 0 && (azimuth != point.azimuth || elevation != point.elevation || point.turn != turns_)) {
    point.azimuth = azimuth;
    point.elevation = elevation;
    point.turn = turns_;
    point.direction = filterToward(std::cos(azimuth) * std::cos(elevation),
                                   std::sin(azimuth) * std::cos(elevation), std::sin(elevation));
  }
  voices_.add(fft_, head_, point.voice, in, point.direction, right);
}

// Feeds the voices of the virtual speakers with what the sounds gave them.
void Engine::renderSpeakers() {
  bool cut[SpeakerPanner::kSpeakers] = {};
  const SpeakerPanner::Set& set = SpeakerPanner::set(layout_);
  for (int c = 0; c < set.count; ++c)
    if (set.point[c] >= 0) cut[set.point[c]] = !(heard_ >> c & 1);
  for (int k = 0; k < SpeakerPanner::kSpeakers; ++k) {
    for (int i = 0; mix().speakerFed[k] && i < kBlock; ++i) speakerEnergy_[k] += mix().speakerBus[k][i] * mix().speakerBus[k][i];
    if (mix().speakerFed[k]) {
      if (speakerQuiet_[k] > Head::kParts) voices_.silence(VoicePool::fixed(k));
      speakerQuiet_[k] = 0;
    } else if (speakerQuiet_[k] <= Head::kParts) {
      ++speakerQuiet_[k];
    }
    if (cut[k]) voices_.silence(VoicePool::fixed(k));
    else if (speakerQuiet_[k] <= Head::kParts)
      voices_.add(fft_, head_, VoicePool::fixed(k), mix().speakerBus[k], speakerDirection_[k]);
  }
}

// The delay and reverb sends, taken after the inserts and the fader.
void Engine::sends(Source& s, const float signal[][kBlock], float azimuth, float elevation, float distance,
                   float fader, float startFader) {
  const FxSlot* delay = s.delayUnit >= 0 ? s.effects.find(Fx::Delay) : nullptr;
  const FxSlot* reverb = s.effects.find(Fx::Reverb);
  if (!delay && !reverb) return;
  float mono[kBlock];
  for (int i = 0; i < kBlock; ++i) mono[i] = s.channels == 2 ? 0.5f * (signal[0][i] + signal[1][i]) : signal[0][i];

  if (delay) echoes(s, *delay, mono, azimuth, elevation, distance, fader, startFader);

  if (reverb) {
    const float share = reverb->on ? dbToGain(std::min(6.f, std::max(-60.f, reverb->p[0]))) : 0.f;
    const float level = fader * share;
    if (s.fresh) s.send = startFader < 0 ? level : startFader * share;
    addGlide(mono, s.send, level, mix().reverbBus);
  }
}

// Makes the echoes and places each: through a voice of its own where the sounds have one, and
// through the field where they do not or when every voice is taken.
void Engine::echoes(Source& s, const FxSlot& delay, const float* mono, float azimuth, float elevation,
                    float distance, float fader, float startFader) {
  const float* p = delay.p;
  const auto within = [](float v, float low, float high) { return std::min(high, std::max(low, v)); };
  float in[kBlock] = {};
  const float target = delay.on ? fader : 0.f;
  float level = !s.fresh ? s.delayIn : startFader < 0 ? target : delay.on ? startFader : 0.f;
  addGlide(mono, level, target, in);
  s.delayIn = level;

  eko::Settings set;
  set.timeMs = p[0];
  set.feedback = within(p[1], 0, 0.95f);
  set.toneHz = p[4];
  set.count = int(within(p[5], 1, float(eko::kEchoes)));
  set.bassHz = p[6];
  set.drift = p[7];
  set.dirt = p[8];
  set.duckDb = p[11];
  set.blur = p[12];
  set.jump = p[13] >= 0.5f;
  float out[eko::kEchoes][kBlock];
  const int count = delays_[s.delayUnit].process(in, kBlock, set, out);
  for (int k = count; k < eko::kEchoes; ++k) std::fill(out[k], out[k] + kBlock, 0.f);

  const float turn = within(p[3], -180, 180) * kPi / 180;
  const float rise = within(p[9], -45, 45) * kPi / 180;
  const float away = within(p[10], 1, 2);
  const float from = std::max(distance, 0.5f);
  const bool own = heads() && !bySpeakers();
  float loudness = std::min(1.f, 2.f * within(p[2], 0, 1));
  float far = from;
  for (int k = 0; k < eko::kEchoes; ++k) {
    EchoPoint& e = echoPoints_[s.delayUnit][k];
    const float times = float(k + 1);
    far = std::min(std::max(60.f, from), far * away);
    // A farther echo is quieter, and past 5 m duller, as a sound moved there would be.
    const float gain = k < count ? loudness * from / far : 0.f;
    if (k < count) loudness *= set.feedback;
    if (far > 5.f && far > from) {
      const float cutoff = 20000.f * (5.f / far) * (5.f / far);
      const float a = 1.f - std::exp(-2.f * kPi * cutoff / kRate);
      for (int i = 0; i < kBlock; ++i) out[k][i] = e.air += a * (out[k][i] + 1e-18f - e.air);
    }
    const float az = azimuth + times * turn;
    const float el = within(elevation + times * rise, -kPi / 2, kPi / 2);

    Point& point = e.point;
    if (own && gain != 0 && point.voice < 0 && !point.field) {
      point.voice = voices_.take();
      point.field = point.voice < 0;
    }
    const float head = point.voice >= 0 ? gain : 0.f;
    renderVoice(point, out[k], s.fresh ? head : e.head, head, az, el);
    e.head = head;
    float to[kField] = {};
    if (!own || point.field) {
      encodeFor(s, az, el, to);
      for (float& g : to) g *= gain;
    }
    addField(out[k], s.echo[k], to, mix().directBus);
    if (point.field) {
      mix().overflow += 1;
      if (gain == 0 && std::all_of(s.echo[k], s.echo[k] + kField, [](float v) { return v == 0; })) point.field = false;
    }
    if (gain != 0) {
      float energy = 0;
      for (int i = 0; i < kBlock; ++i) energy += out[k][i] * out[k][i];
      heard(az, energy * gain * gain);
    }
  }
}

// The two unrelated tails go to the front pair and, crossed over, to the speakers behind, so that
// the room is all round.
void Engine::tailToSpeakers() {
  float tail[2][kBlock] = {};
  runTail(tail[0], tail[1]);
  const SpeakerPanner::Set& set = SpeakerPanner::set(placedIn());
  int behind[2] = {-1, -1};
  for (int side = 0; side < 2; ++side) {
    float best = 0.7f;   // radians from 120 degrees round
    for (int c = 0; c < set.count; ++c) {
      const float off = std::fabs(SpeakerPanner::speakerAzimuth(set.point[c]) - (side ? -2.0944f : 2.0944f));
      if (SpeakerPanner::speakerElevation(set.point[c]) == 0 && off < best) best = off, behind[side] = c;
    }
  }
  const bool round = behind[0] >= 0 && behind[1] >= 0;
  const float share = round ? 0.70710678f : 1.f;
  for (int side = 0; side < 2; ++side)
    for (int i = 0; i < kBlock; ++i) {
      feedOut_[frontPair(side)][i] += share * tail[side][i];
      if (round) feedOut_[behind[1 - side]][i] += share * tail[side][i];
    }
}

void Engine::runTail(float* left, float* right) {
  if (second()) diffuse_->process(mix().tailIn, left, right);
  else tail_.process(mix().tailIn, left, right);
}

void Engine::runReverb() {
  const bool silent = std::all_of(mix().reverbBus, mix().reverbBus + kBlock, [](float v) { return std::fabs(v) < 1e-9f; });
  // Runs while something is sent and until the tail is well below hearing.
  const int tail = int(reverbSeconds_ * 1.5f * kRate / kBlock) + 64;
  quietReverb_ = silent ? std::min(quietReverb_ + 1, 1 << 30) : 0;
  if (quietReverb_ > tail) return;
  for (int i = 0; i < kBlock; ++i) {
    predelay_.push(mix().reverbBus[i]);
    float out[RoomReverb::kLines];
    reverb_.tick(0.25f * predelay_.read(predelaySamples_), out);
    float energy = 0;
    for (float line : out) energy += line * line;
    levels_[kMaxSources] = std::max(levels_[kMaxSources], std::sqrt(energy));
    for (int line = 0; line < RoomReverb::kLines; ++line)
      for (int h = 0; h < kField; ++h) mix().directBus[h][i] += out[line] * reverbField_[line][h];
  }
}

void Engine::space(Source& s, int index, const float signal[][kBlock], float fader, float level, float startFader) {
  const FxSlot* slot = s.effects.find(Fx::Harmattan);
  int to = -1;
  float share = 0;
  if (slot) {
    const int where = std::min(2, std::max(0, int(slot->p[harmattan::kParams])));
    to = where ? where - 1 : ownSpace_ == index ? kOwnSpace : -1;
    if (to >= 0 && slot->on)
      share = where ? dbToGain(std::min(6.f, std::max(-60.f, slot->p[harmattan::kParams + 1]))) : 1.f;
  }
  const bool sounding = std::any_of(s.reflectors, s.reflectors + kSpaces,
                                    [](const harmattan::Reflector& r) { return r.sounding(); });
  if (to < 0 && !sounding) {
    s.echoing = false;
    return;
  }
  auto& line = echoLines_[size_t(index)];
  if (!s.echoing) line.clear();
  s.echoing = true;
  float mono[kBlock];
  for (int i = 0; i < kBlock; ++i) {
    mono[i] = s.channels == 2 ? 0.5f * (signal[0][i] + signal[1][i]) : signal[0][i];
    line.push(mono[i]);
  }
  if (to >= 0) {
    const float target = fader * share;
    if (s.spaceSlot != to) s.spaceSend = s.fresh ? (startFader < 0 ? target : startFader * share) : 0.f;
    addGlide(mono, s.spaceSend, target, mix().spaceBus[to]);
    s.spaceSlot = to;
  }
  for (int k = 0; k < kSpaces; ++k) {
    float early = 0;
    float half[3] = {1, 1, 1}, ahead = 0;
    if (spaceOn_[k]) spaces_[size_t(k)].box(half, ahead);
    if (k == to && spaceOn_[k]) early = fader * share * level * spaces_[size_t(k)].earlyLevel() * spaceGain_[k];
    s.reflectors[k].run(line, s.pos, half, ahead, early, mix().echoBus[k]);
  }
}

void Engine::runSpaces() {
  for (int k = 0; k < kSpaces; ++k) {
    if (spaceOn_[k]) {
      harmattan::Harmattan& room = spaces_[size_t(k)];
      float in[kBlock] = {};
      addGlide(mix().spaceBus[k], spaceGainNow_[k], spaceGain_[k], in);
      room.process(in, mix().directBus);
      levels_[kMaxSources + 1 + k] = std::max(levels_[kMaxSources + 1 + k], room.level());
      // The walls take the same treble from the reflections as from the tail.
      const float pole = room.tone();
      for (int d = 0; d < harmattan::kDirections; ++d) {
        float y = echoTone_[k][d];
        float heard[kBlock];
        float any = std::fabs(y);
        for (int i = 0; i < kBlock; ++i) {
          y += pole * (mix().echoBus[k][d][i] - y);
          heard[i] = y;
          any = std::max(any, std::fabs(mix().echoBus[k][d][i]));
        }
        echoTone_[k][d] = std::fabs(y) > 1e-9f ? y : 0.f;
        if (any <= 1e-9f) continue;
        for (int h = 0; h < kField; ++h)
          for (int i = 0; i < kBlock; ++i) mix().directBus[h][i] += heard[i] * echoGains_[d][h];
      }
    }
  }
}

// Runs a filter unless its input has been silent for longer than the filter is, when it holds
// only zeros and has nothing left to say. This spares the room while the short filters or
// stereo playback leave its input empty.
bool Engine::convolve(FieldConvolver& filter, RealFft& fft, const float bus[kField][kBlock], int& quiet) {
  const bool silent = std::all_of(&bus[0][0], &bus[0][0] + kField * kBlock, [](float v) { return v == 0; });
  quiet = silent ? std::min(quiet + 1, filter.partitions() + 1) : 0;
  if (quiet > filter.partitions()) return false;
  filter.push(fft, bus);
  return true;
}

int Engine::frontPair(int side) const {
  const SpeakerPanner::Set& set = SpeakerPanner::set(placedIn());
  const int wide = placedIn() == Layout::Quad ? 3 : 1;
  for (int c = 0; c < set.count; ++c)
    if (set.point[c] == wide + side) return c;
  return side;
}

// The virtual speakers, the field decoded to the same places, and dry sounds in the front pair.
// The feed on its way to real loudspeakers, and folded to two for the meters as foldedLevel()
// folds a sound.
void Engine::playSpeakers(float* left, float* right) {
  const SpeakerPanner::Set& set = SpeakerPanner::set(placedIn());
  for (int c = 0; c < set.count; ++c) {
    if (set.point[c] >= 0)
      for (int i = 0; i < kBlock; ++i) speakerEnergy_[set.point[c]] += feedOut_[c][i] * feedOut_[c][i];
    if (!(heard_ >> c & 1)) std::fill(feedOut_[c], feedOut_[c] + kBlock, 0.f);
  }
  out_.process(feedOut_, set.count);
  for (int c = 0; c < set.count; ++c) {
    if (set.point[c] < 0) continue;
    const SpeakerPanner::Point& at = SpeakerPanner::speaker(set.point[c]);
    const bool middle = at.azimuth == 0 || std::fabs(at.azimuth) == 180;
    const bool front = at.elevation == 0 && std::fabs(at.azimuth) <= 60;
    const float share = middle ? (at.azimuth == 0 ? std::sqrt(0.5f) : 0.5f) : front ? 1.f : std::sqrt(0.5f);
    for (int i = 0; i < kBlock; ++i) {
      if (middle || at.azimuth > 0) left[i] += share * feedOut_[c][i];
      if (middle || at.azimuth < 0) right[i] += share * feedOut_[c][i];
    }
  }
  live_.push(left, right, kBlock);
  peakLeft_.push(left, kBlock);
  peakRight_.push(right, kBlock);
}

void Engine::mixFeed() {
  const SpeakerPanner::Set& set = SpeakerPanner::set(placedIn());
  decoder_.set(placedIn());
  const bool bass = filterBass();
  bool placed = false;
  for (int c = 0; c < speakers::kChannels; ++c) {
    float* out = feedOut_[c];
    const int point = c < set.count ? set.point[c] : SpeakerPanner::kLfe;
    if (point < 0) {
      // 22.2 has two low channels; the first carries it.
      if (bass && c < set.count && !placed) std::copy_n(bass_, kBlock, out), placed = true;
      else std::fill(out, out + kBlock, 0.f);
      continue;
    }
    std::copy_n(mix().speakerBus[point], kBlock, out);
    for (int h = 0; h < kField; ++h) {
      const float g = decoder_.at(c, h);
      for (int i = 0; i < kBlock; ++i) out[i] += g * mix().directBus[h][i];
    }
    for (int side = 0; side < 2; ++side)
      if (c == frontPair(side))
        for (int i = 0; i < kBlock; ++i) out[i] += mix().dryBus[side][i];
  }
}

void Engine::placeWalls() {
  for (int r = 0; r < 2; ++r)
    for (int h = 0; h < kField; ++h) {
      const float gain = reflectionGains_[r][h];
      float* __restrict to = mix().directBus[h];
      for (int i = 0; i < kBlock; ++i) to[i] += gain * mix().wallBus[r][i];
    }
}

// Runs a stage for every lane, on the helpers' threads where there are any.
void Engine::shareOut(void (Engine::*stage)(int)) {
  if (lanes_ == 1) return (this->*stage)(0);
  struct Job {
    Engine* engine;
    void (Engine::*stage)(int);
  } job{this, stage};
  helpers_.run(helpers_.with, [](void* arg, int lane) {
    const Job& j = *static_cast<Job*>(arg);
    const int before = tlsLane;
    tlsLane = lane;
    (j.engine->*j.stage)(lane);
    tlsLane = before;
  }, &job);
}

void Engine::insertLane(int lane) {
  for (int i = lane; i < kMaxSources; i += lanes_)
    if (sources_[i].active) runInsertChain(sources_[i], i);
}

// Echo lines share their memory, and a sound that steps aside reads where its lead has got to.
bool Engine::alone(const Source& s) const {
  return s.delayUnit >= 0 || (s.effects.find(Fx::GiveWay) && s.giveWay[giveway::kAside] > 0);
}

void Engine::renderLane(int lane) {
  for (int i = lane; i < kMaxSources; i += lanes_)
    if (sources_[i].active && (lanes_ == 1 || !alone(sources_[i]))) render(sources_[i], i);
}

void Engine::clearMix(Mix& m) {
  std::fill(&m.directBus[0][0], &m.directBus[0][0] + kField * kBlock, 0.f);
  std::fill(&m.roomBus[0][0], &m.roomBus[0][0] + kField * kBlock, 0.f);
  std::fill(&m.dryBus[0][0], &m.dryBus[0][0] + 2 * kBlock, 0.f);
  std::fill(m.reverbBus, m.reverbBus + kBlock, 0.f);
  std::fill(&m.wallBus[0][0], &m.wallBus[0][0] + 2 * kBlock, 0.f);
  m.walls = false;
  if (inEnvironment()) {
    std::fill(&m.earlyBus[0][0], &m.earlyBus[0][0] + 2 * environment::kDirections * kBlock, 0.f);
    std::fill(m.earlyUsed, m.earlyUsed + 2 * environment::kDirections, false);
    std::fill(m.tailIn, m.tailIn + kBlock, 0.f);
  }
  std::fill(&m.spaceBus[0][0], &m.spaceBus[0][0] + kSpaces * kBlock, 0.f);
  std::fill(&m.echoBus[0][0][0], &m.echoBus[0][0][0] + kSpaces * harmattan::kDirections * kBlock, 0.f);
  std::fill(m.bassBus, m.bassBus + kBlock, 0.f);
  m.bassFed = false;
  std::fill(&m.speakerBus[0][0], &m.speakerBus[0][0] + SpeakerPanner::kSpeakers * kBlock, 0.f);
  std::fill(m.speakerFed, m.speakerFed + SpeakerPanner::kSpeakers, false);
  m.overflow = 0;
}

void Engine::sumLanes(int lanes) {
  const auto add = [](float* to, const float* from, int count) {
    for (int i = 0; i < count; ++i) to[i] += from[i];
  };
  Mix& all = mixes_[0];
  for (int l = 1; l < lanes; ++l) {
    Mix& m = mixes_[l];
    add(&all.directBus[0][0], &m.directBus[0][0], kField * kBlock);
    add(&all.roomBus[0][0], &m.roomBus[0][0], kField * kBlock);
    add(&all.dryBus[0][0], &m.dryBus[0][0], 2 * kBlock);
    add(all.reverbBus, m.reverbBus, kBlock);
    add(&all.wallBus[0][0], &m.wallBus[0][0], 2 * kBlock);
    all.walls = all.walls || m.walls;
    if (inEnvironment()) {
      add(&all.earlyBus[0][0], &m.earlyBus[0][0], 2 * environment::kDirections * kBlock);
      for (int d = 0; d < 2 * environment::kDirections; ++d) all.earlyUsed[d] = all.earlyUsed[d] || m.earlyUsed[d];
      add(all.tailIn, m.tailIn, kBlock);
    }
    add(&all.spaceBus[0][0], &m.spaceBus[0][0], kSpaces * kBlock);
    add(&all.echoBus[0][0][0], &m.echoBus[0][0][0], kSpaces * harmattan::kDirections * kBlock);
    add(all.bassBus, m.bassBus, kBlock);
    all.bassFed = all.bassFed || m.bassFed;
    add(&all.speakerBus[0][0], &m.speakerBus[0][0], SpeakerPanner::kSpeakers * kBlock);
    for (int k = 0; k < SpeakerPanner::kSpeakers; ++k) all.speakerFed[k] = all.speakerFed[k] || m.speakerFed[k];
    all.overflow += m.overflow;
    // What was heard from each side builds up until it is read.
    for (int k = 0; k < kSectors; ++k) all.sectors[k] += m.sectors[k], m.sectors[k] = 0;
  }
}

void Engine::process(float* left, float* right) {
  // A file of objects is made on one thread, so that it is the same bytes every time.
  lanes_ = helpers_.run && (feed_ == Feed::None || live_speakers_) ? std::min(kLanes, std::max(1, helpers_.lanes)) : 1;
  for (int l = 0; l < lanes_; ++l) clearMix(mixes_[l]);
  voices_.begin(lanes_);
  if (feed_ == Feed::Objects) std::fill(&objectOut_[0][0][0], &objectOut_[0][0][0] + kMaxSources * 2 * kBlock, 0.f);
  // The leads are listened to before anything is rendered, so the others answer in this block.
  for (int i = 0; i < kMaxSources; ++i)
    if (keyBlocks_[i] >= 0) pushKey(i);
  // Every sound's inserts run before any is placed, so that a group can be heard together.
  shareOut(&Engine::insertLane);
  hearGroups();
  shareOut(&Engine::renderLane);
  sumLanes(lanes_);
  for (int i = 0; lanes_ > 1 && i < kMaxSources; ++i)
    if (sources_[i].active && alone(sources_[i])) render(sources_[i], i);
  const bool starting = resetPending_;
  resetPending_ = false;
  if (mix().walls) placeWalls();
  if (inEnvironment()) {
    placeEnvironment();
    if (feed_ == Feed::None) runTail(mix().dryBus[0], mix().dryBus[1]);
  }
  runReverb();
  runSpaces();
  if (feed_ != Feed::None) {
    mixFeed();
    if (inEnvironment() && !second()) runTail(feedOut_[frontPair(0)], feedOut_[frontPair(1)]);
    if (inEnvironment() && second()) tailToSpeakers();
    std::fill(left, left + kBlock, 0.f);
    std::fill(right, right + kBlock, 0.f);
    if (live_speakers_) playSpeakers(left, right);
    ++heardBlocks_;
    return;
  }
  if (heads()) renderSpeakers();
  const SpeakerPanner::Set& set = SpeakerPanner::set(layout_);
  const bool subwoofer = std::find(set.point, set.point + set.count, SpeakerPanner::kLfe) != set.point + set.count;
  const int low = int(std::find(set.point, set.point + set.count, SpeakerPanner::kLfe) - set.point);
  if (filterBass() && subwoofer && (heard_ >> low & 1)) {
    // A room plays its low channel 10 dB up (ITU-R BS.775), shared here between the ears.
    constexpr float kRoomGain = 2.2361f;
    for (int i = 0; i < kBlock; ++i) {
      mix().dryBus[0][i] += kRoomGain * bass_[i];
      mix().dryBus[1][i] += kRoomGain * bass_[i];
    }
  }

  // What reaches the ears as a field turns with the head too.
  if (listener_.yaw != 0 || yawNow_ != 0) {
    // By the short way round.
    const float end = yawNow_ + std::remainder(listener_.yaw - yawNow_, 2 * kPi);
    Listener::turnField(mix().directBus, yawNow_, end);
    Listener::turnField(mix().roomBus, yawNow_, end);
    yawNow_ = listener_.yaw;
  }
  const int bank = int(heads() ? Renderer::Heads : Renderer::Field);
  float spectrum[2][2 * kPadded] = {};
  if (convolve(direct_, fft_, mix().directBus, quietDirect_)) direct_.accumulate(bank, spectrum, direct_.partitions());
  const bool late = late_ && heads();
  const int roomBank = heads() && shortTail_ ? kShortBank : bank;
  const int roomParts = late ? LateRoom::kStart / kBlock : roomBank == kShortBank ? kShortTail / kBlock : room_.partitions();
  const bool alone = heardAlone_ && bySpeakers();
  if (convolve(room_, fft_, mix().roomBus, quietRoom_) && !alone) room_.accumulate(roomBank, spectrum, roomParts);
  float filtered[2][kBlock];
  voices_.finish(fft_, spectrum, filtered[0], filtered[1]);
  // The head's filters are stored at their level; the field's are raised here.
  const float level = heads() ? 1.f : kBinauralGain;
  const int delay = heads() ? kDryDelay : kFieldDryDelay;
  float* out[2] = {left, right};
  for (int ear = 0; ear < 2; ++ear)
    for (int i = 0; i < kBlock; ++i) {
      dryDelay_[ear].push(mix().dryBus[ear][i]);
      out[ear][i] = dryDelay_[ear].read(delay) + level * filtered[ear][i] + (late ? lateIn_[ear][i] : 0.f);
    }
  if (starting) {                                            // a render begins at its settings
    bus_.snap();
    lowsNow_ = lowsDb_;
    airNow_ = airDb_;
    widthNow_ = width_;
    toneRuns_ = lowsDb_ != 0 || airDb_ != 0 || width_ != 1;
  }
  tone(left, right);
  bus_.process(left, right, kBlock);
  limiter_.process(left, right, kBlock);
  // What both ears share is taken over about 400 ms.
  double sums[3] = {};
  for (int i = 0; i < kBlock; ++i) {
    sums[0] += double(left[i]) * right[i];
    sums[1] += double(left[i]) * left[i];
    sums[2] += double(right[i]) * right[i];
  }
  for (int k = 0; k < 3; ++k) ears_[k] += (kBlock / 19200.0) * (sums[k] - ears_[k]);
  ++heardBlocks_;
  live_.push(left, right, kBlock);
  peakLeft_.push(left, kBlock);
  peakRight_.push(right, kBlock);
}
