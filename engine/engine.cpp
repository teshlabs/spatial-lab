#include "engine.h"
#include <algorithm>
#include <cmath>
#include <vector>

namespace {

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

}  // namespace

Engine::Engine() {
  encode3(100.f * kPi / 180.f, 0, reflectionGains_[0]);
  encode3(-100.f * kPi / 180.f, 0, reflectionGains_[1]);
  static const int delays[2][3] = {{113, 337, 601}, {151, 281, 743}};
  for (auto& source : sources_)
    for (int side = 0; side < 2; ++side)
      for (int i = 0; i < 3; ++i) source.decor[side][i].delay = delays[side][i];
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
      direct_.setFilter(fft_, c, ear, d, kDirectTaps);
      std::copy(ambient[ear] + c * kAmbientTaps, ambient[ear] + (c + 1) * kAmbientTaps, tail.begin());
      for (int i = 0; i < kDirectTaps; ++i) tail[i] -= kAmbientDirectGain * d[i];
      room_.setFilter(fft_, c, ear, tail.data(), kAmbientTaps);
    }
}

void Engine::setSource(int index, int channels, const SourceParams& params) {
  Source& s = sources_[index];
  // A NaN would stick in the smoothed position for good, so such settings are ignored.
  if (!std::isfinite(params.azimuth + params.elevation + params.distance + params.width + params.gain)) return;
  if (!s.active || s.channels != channels) clear(s);
  s.active = true;
  s.channels = channels;
  s.params = params;
}

void Engine::removeSource(int index) {
  Source& s = sources_[index];
  s.active = false;
  s.pathCount = 0;
  setEffects(index, nullptr, 0);
}

void Engine::setEffects(int index, const FxSlot* slots, int count) {
  Source& s = sources_[index];
  s.effects.set(slots, count);
  const bool wants = s.effects.find(Fx::Delay) != nullptr;
  if (wants && s.delayUnit < 0) {
    for (int u = 0; u < kMaxDelays; ++u)
      if (!delayUsed_[u]) {
        delayUsed_[u] = true;
        delays_[u].clear();
        s.delayUnit = u;
        break;
      }
  } else if (!wants && s.delayUnit >= 0) {
    delayUsed_[s.delayUnit] = false;
    s.delayUnit = -1;
    for (auto& e : s.echo) std::fill(e, e + kField, 0.f);
    s.delayIn = 0;
  }
  if (!s.effects.find(Fx::Reverb)) s.send = 0;
}

void Engine::setReverb(float seconds, float damping, float predelayMs) {
  if (!std::isfinite(seconds + damping + predelayMs)) return;
  reverbSeconds_ = std::min(8.f, std::max(0.1f, seconds));
  reverb_.set(reverbSeconds_, std::min(0.95f, std::max(0.f, damping)));
  predelaySamples_ = int(std::min(150.f, std::max(0.f, predelayMs)) * kRate / 1000);
}

void Engine::setMaster(float pushDb, float ceilingDb, float releaseMs) {
  if (!std::isfinite(pushDb + ceilingDb + releaseMs)) return;
  push_ = dbToGain(std::min(24.f, std::max(0.f, pushDb)));
  limiter_.setCeilingDb(std::min(-1.25f, std::max(-24.f, ceilingDb)));
  limiter_.setReleaseMs(std::min(1000.f, std::max(10.f, releaseMs)));
}

void Engine::setMakeSpace(const MakeSpace& space) {
  if (!std::isfinite(space.downDb + space.dipDb + space.radians)) return;
  space_ = space;
  space_.downDb = std::min(40.f, std::max(0.f, space.downDb));
  space_.dipDb = std::min(18.f, std::max(0.f, space.dipDb));
  space_.radians = std::min(kPi / 2, std::max(0.f, space.radians));
}

bool Engine::saturating() const {
  return std::any_of(sources_.begin(), sources_.end(),
                     [](const Source& s) { return s.active && s.effects.saturates(); });
}

void Engine::setPath(int index, const PathPoint* points, int count) {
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
}

void Engine::clear(Source& s) {
  s.fresh = true;
  s.air[0] = s.air[1] = 0;
  s.now = {};
  s.reflections.clear();
  for (auto& side : s.decor)
    for (auto& ap : side) ap.line.clear();
  s.effects.clear();
  if (s.delayUnit >= 0) delays_[s.delayUnit].clear();
  s.delayIn = s.send = 0;
  for (auto& e : s.echo) std::fill(e, e + kField, 0.f);
  for (auto& d : s.dip) d.s1 = d.s2 = 0;
}

void Engine::reset() {
  for (auto& s : sources_) {
    clear(s);
    std::fill(&s.in[0][0], &s.in[0][0] + 2 * kBlock, 0.f);
  }
  direct_.reset();
  room_.reset();
  limiter_.reset();
  dryDelay_[0].clear();
  dryDelay_[1].clear();
  reverb_.clear();
  predelay_.clear();
  quietReverb_ = 1 << 30;
  speech_.clear();
  live_.restart();
  peakLeft_ = TruePeak();
  peakRight_ = TruePeak();
  pushNow_ = push_;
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

void Engine::render(Source& s, int index) {
  const SourceParams& p = s.params;
  float want[3] = {p.distance * std::cos(p.azimuth) * std::cos(p.elevation),
                   p.distance * std::sin(p.azimuth) * std::cos(p.elevation),
                   p.distance * std::sin(p.elevation)};
  if (s.pathCount) pathAt(s.path, s.pathCount, time_, want);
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

  // What making space asks of this sound just now. The voice is left as it is.
  const bool music = space_.mode != Space::Off && index != space_.voice;
  const float speaking = music ? speech_.amount() : 0.f;

  const float flat = std::hypot(s.pos[0], s.pos[1]);
  const float elevation = std::atan2(s.pos[2], flat);
  const float distance = std::hypot(flat, s.pos[2]);
  const float near = std::max(distance, 0.5f);
  const float dryMix = s.mix[int(Mode::Dry)], nearMix = s.mix[int(Mode::Near)];
  const float roomMix = s.mix[int(Mode::Room)], wideMix = s.mix[int(Mode::Wide)];
  const bool stereo = s.channels == 2;
  const float directShare = shortFilters_ ? 1.f : kAmbientDirectGain;
  const float tailShare = shortFilters_ ? 0.f : 1.f;

  // Air: only past 5 m, fading in over the next metre so there is no step.
  float signal[kVoices][kBlock] = {};
  const float cutoff = 20000.f * (5.f / std::max(distance, 5.f)) * (5.f / std::max(distance, 5.f));
  const float a = 1.f - std::exp(-2.f * kPi * cutoff / kRate);
  const float wet = std::min(1.f, std::max(0.f, distance - 5.f));
  float in[2][kBlock];
  for (int c = 0; c < s.channels; ++c)
    for (int i = 0; i < kBlock; ++i) {
      // The tiny offset keeps fading filter states out of the denormal range, where some
      // processors run many times slower.
      in[c][i] = (std::fabs(s.in[c][i]) < 1e4f ? s.in[c][i] : 0.f) + 1e-18f;
    }
  float* channels[2] = {in[0], in[1]};
  s.effects.process(channels, s.channels, kBlock, align_, factor_, oversampling_);
  if (space_.dips() && speaking > 0) {
    for (int c = 0; c < s.channels; ++c) {
      s.dip[c].set(kRate, MakeSpace::kDipHz, MakeSpace::kDipQ, -space_.dipDb * speaking);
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

  // Where the sound goes and how loud, for a given amount of speech.
  struct Aim {
    Gains gains = {};
    float azimuth = 0, fader = 0;
  };
  auto aimFor = [&](float amount) {
    Aim aim;
    Gains& to = aim.gains;
    const float gain = p.gain * (space_.down() ? dbToGain(-space_.downDb * amount) : 1.f);
    const float level = gain * (p.lockLevel ? 1.f : 1.f / near);
    const float roomLevel = gain * (p.lockLevel ? std::sqrt(near) : 1.f / std::sqrt(near));
    float azimuth = std::atan2(s.pos[1], s.pos[0]);
    float spread = p.width;
    if (space_.moves() && amount > 0) {
      const Source& voice = sources_[std::max(0, space_.voice)];
      const float from = std::remainder(azimuth - std::atan2(voice.pos[1], voice.pos[0]), 2 * kPi);
      // Sounds near the voice move furthest; one right behind it opposite to nothing at all.
      const float push = space_.radians * amount * (1 - std::fabs(from) / kPi);
      if (std::fabs(from) > 0.09f) azimuth += from > 0 ? push : -push;
      else if (stereo || wideMix > 0) spread += 2 * push;
      else azimuth += index % 2 ? push : -push;
    }
    aim.azimuth = azimuth;
    aim.fader = gain;

    auto place = [&](int voice, float offset, float directGain, float roomGain) {
      float g[kField];
      panner_.encode(layout_, azimuth + offset, elevation, g);
      for (int h = 0; h < kField; ++h) {
        to.direct[voice][h] = g[h] * directGain;
        to.room[voice][h] = g[h] * roomGain;
      }
    };
    const float side = std::sin(azimuth) * std::cos(elevation);   // +1 hard left, -1 hard right
    if (stereo) {
      const float direct = level * (nearMix + (roomMix + wideMix) * directShare);
      const float tail = roomLevel * (roomMix + wideMix) * tailShare;
      place(0, 0.5f * spread, direct, tail);
      place(1, -0.5f * spread, direct, tail);
      to.dry[0][0] = level * dryMix * std::min(1.f, 1.f + side);
      to.dry[1][1] = level * dryMix * std::min(1.f, 1.f - side);
    } else {
      place(0, 0, level * (nearMix + roomMix * directShare), roomLevel * roomMix * tailShare);
      const float half = std::sqrt(0.5f) * wideMix;   // two copies, same total power as one
      place(2, 0.5f * spread, level * half * directShare, roomLevel * half * tailShare);
      place(3, -0.5f * spread, level * half * directShare, roomLevel * half * tailShare);
      const float theta = (1.f - side) * kPi / 4;
      to.dry[0][0] = level * dryMix * std::cos(theta);
      to.dry[0][1] = level * dryMix * std::sin(theta);
    }
    to.reflection = roomLevel * (roomMix + wideMix) * kReflectionLevel;
    return aim;
  };
  const Aim now = aimFor(speaking);
  const Gains& to = now.gains;
  // A render starts as playback does, from silence, where nobody has spoken yet.
  const bool starting = jump && resetPending_;
  const Aim before = starting && speaking > 0 ? aimFor(0) : now;
  if (starting) {
    s.now = before.gains;
  }


  if (!stereo && (wideMix > 0 || s.now.direct[2][0] != 0)) {
    for (int sideIndex = 0; sideIndex < 2; ++sideIndex)
      for (int i = 0; i < kBlock; ++i) {
        float v = signal[0][i];
        for (auto& ap : s.decor[sideIndex]) v = ap.tick(v);
        signal[2 + sideIndex][i] = v;
      }
  }

  for (int v = 0; v < kVoices; ++v) {
    // Voices that are silent now and were silent before have no signal written and are skipped.
    addField(signal[v], s.now.direct[v], to.direct[v], directBus_);
    addField(signal[v], s.now.room[v], to.room[v], roomBus_);
  }
  for (int c = 0; c < s.channels; ++c)
    for (int ear = 0; ear < 2; ++ear) addGlide(signal[c], s.now.dry[c][ear], to.dry[c][ear], dryBus_[ear]);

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
  if (s.now.reflection != 0 || to.reflection != 0) {
    for (int r = 0; r < 2; ++r) {
      float from[kField], until[kField];
      for (int h = 0; h < kField; ++h) {
        from[h] = reflectionGains_[r][h] * s.now.reflection;
        until[h] = reflectionGains_[r][h] * to.reflection;
      }
      addField(reflected[r], from, until, directBus_);
    }
  }
  s.now.reflection = to.reflection;
  sends(s, signal, now.azimuth, elevation, now.fader, starting ? before.fader : -1);
  s.fresh = false;
}

// The delay and reverb sends, taken after the inserts and the fader.
void Engine::sends(Source& s, const float signal[][kBlock], float azimuth, float elevation, float fader,
                   float startFader) {
  const FxSlot* delay = s.delayUnit >= 0 ? s.effects.find(Fx::Delay) : nullptr;
  const FxSlot* reverb = s.effects.find(Fx::Reverb);
  if (!delay && !reverb) return;
  float mono[kBlock];
  for (int i = 0; i < kBlock; ++i) mono[i] = s.channels == 2 ? 0.5f * (signal[0][i] + signal[1][i]) : signal[0][i];

  if (delay) {
    float in[kBlock] = {};
    const float target = delay->on ? fader : 0.f;
    float level = !s.fresh ? s.delayIn : startFader < 0 ? target : delay->on ? startFader : 0.f;
    addGlide(mono, level, target, in);
    s.delayIn = level;
    float out[SpatialDelay::kEchoes][kBlock];
    const float ms = std::min(500.f, std::max(20.f, delay->p[0]));
    delays_[s.delayUnit].process(in, kBlock, int(ms * kRate / 1000), std::min(20000.f, std::max(200.f, delay->p[4])), out);
    const float feedback = std::min(0.95f, std::max(0.f, delay->p[1]));
    const float spread = std::min(180.f, std::max(-180.f, delay->p[3])) * kPi / 180;
    float loudness = dbToGain(std::min(0.f, std::max(-60.f, delay->p[2])));
    for (int k = 0; k < SpatialDelay::kEchoes; ++k) {
      float to[kField];
      panner_.encode(layout_, azimuth + float(k + 1) * spread, elevation, to);
      for (float& g : to) g *= loudness;
      addField(out[k], s.echo[k], to, directBus_);
      loudness *= feedback;
    }
  }

  if (reverb) {
    const float share = reverb->on ? dbToGain(std::min(6.f, std::max(-60.f, reverb->p[0]))) : 0.f;
    const float level = fader * share;
    if (s.fresh) s.send = startFader < 0 ? level : startFader * share;
    addGlide(mono, s.send, level, reverbBus_);
  }
}

void Engine::runReverb() {
  const bool silent = std::all_of(reverbBus_, reverbBus_ + kBlock, [](float v) { return std::fabs(v) < 1e-9f; });
  // Runs while something is sent and until the tail is well below hearing.
  const int tail = int(reverbSeconds_ * 1.5f * kRate / kBlock) + 64;
  quietReverb_ = silent ? std::min(quietReverb_ + 1, 1 << 30) : 0;
  if (quietReverb_ > tail) return;
  for (int i = 0; i < kBlock; ++i) {
    predelay_.push(reverbBus_[i]);
    float out[RoomReverb::kLines];
    reverb_.tick(0.25f * predelay_.read(predelaySamples_), out);
    for (int line = 0; line < RoomReverb::kLines; ++line)
      for (int h = 0; h < kField; ++h) directBus_[h][i] += out[line] * reverbField_[line][h];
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

void Engine::process(float* left, float* right) {
  std::fill(&directBus_[0][0], &directBus_[0][0] + kField * kBlock, 0.f);
  std::fill(&roomBus_[0][0], &roomBus_[0][0] + kField * kBlock, 0.f);
  std::fill(&dryBus_[0][0], &dryBus_[0][0] + 2 * kBlock, 0.f);
  std::fill(reverbBus_, reverbBus_ + kBlock, 0.f);

  align_ = saturating();
  // The voice is listened to before anything is rendered, so the music answers in the same block.
  if (space_.mode != Space::Off && space_.voice >= 0 && space_.voice < kMaxSources && sources_[space_.voice].active) {
    const Source& voice = sources_[space_.voice];
    speech_.push(voice.in[0], kBlock, voice.params.gain);
  } else {
    speech_.clear();
  }
  for (int i = 0; i < kMaxSources; ++i)
    if (sources_[i].active) render(sources_[i], i);
  resetPending_ = false;
  runReverb();

  float spectrum[2][2 * kPadded] = {};
  if (convolve(direct_, fft_, directBus_, quietDirect_)) direct_.accumulate(spectrum);
  if (convolve(room_, fft_, roomBus_, quietRoom_)) room_.accumulate(spectrum);
  float* out[2] = {left, right};
  for (int ear = 0; ear < 2; ++ear) {
    float time[kFftSize];
    fft_.inverse(spectrum[ear], spectrum[ear] + kPadded, time);
    for (int i = 0; i < kBlock; ++i) {
      dryDelay_[ear].push(dryBus_[ear][i]);
      out[ear][i] = dryDelay_[ear].read(kDryDelay) + kBinauralGain * time[kBlock + i];
    }
  }
  if (push_ != 1 || pushNow_ != 1) {
    const float step = (push_ - pushNow_) / kBlock;
    for (int i = 0; i < kBlock; ++i) {
      const float g = pushNow_ + step * float(i + 1);
      left[i] *= g;
      right[i] *= g;
    }
    pushNow_ = push_;
  }
  limiter_.process(left, right, kBlock);
  live_.push(left, right, kBlock);
  peakLeft_.push(left, kBlock);
  peakRight_.push(right, kBlock);
}
