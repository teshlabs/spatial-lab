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
  sources_[index].active = false;
  sources_[index].pathCount = 0;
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

void Engine::render(Source& s) {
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

  const float flat = std::hypot(s.pos[0], s.pos[1]);
  const float azimuth = std::atan2(s.pos[1], s.pos[0]);
  const float elevation = std::atan2(s.pos[2], flat);
  const float distance = std::hypot(flat, s.pos[2]);
  const float near = std::max(distance, 0.5f);
  const float level = p.gain * (p.lockLevel ? 1.f : 1.f / near);
  const float roomLevel = p.gain * (p.lockLevel ? std::sqrt(near) : 1.f / std::sqrt(near));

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
  for (int c = 0; c < s.channels; ++c)
    for (int i = 0; i < kBlock; ++i) {
      // The tiny offset keeps fading filter states out of the denormal range, where some
      // processors run many times slower.
      const float x = (std::fabs(s.in[c][i]) < 1e4f ? s.in[c][i] : 0.f) + 1e-18f;
      s.air[c] += a * (x - s.air[c]);
      signal[c][i] = x + wet * (s.air[c] - x);
    }

  Gains to = {};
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
    place(0, 0.5f * p.width, direct, tail);
    place(1, -0.5f * p.width, direct, tail);
    to.dry[0][0] = level * dryMix * std::min(1.f, 1.f + side);
    to.dry[1][1] = level * dryMix * std::min(1.f, 1.f - side);
  } else {
    place(0, 0, level * (nearMix + roomMix * directShare), roomLevel * roomMix * tailShare);
    const float half = std::sqrt(0.5f) * wideMix;   // two copies, same total power as one
    place(2, 0.5f * p.width, level * half * directShare, roomLevel * half * tailShare);
    place(3, -0.5f * p.width, level * half * directShare, roomLevel * half * tailShare);
    const float theta = (1.f - side) * kPi / 4;
    to.dry[0][0] = level * dryMix * std::cos(theta);
    to.dry[0][1] = level * dryMix * std::sin(theta);
  }
  to.reflection = roomLevel * (roomMix + wideMix) * kReflectionLevel;

  if (jump && resetPending_) s.now = to;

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
  const int before = jump ? gap : s.reflectionDelay;
  for (int i = 0; i < kBlock; ++i) {
    float mono = signal[0][i];
    if (stereo) mono = 0.5f * (mono + signal[1][i]);
    s.reflections.push(mono);
    // When the gap changes, fading between the two taps avoids a pitch bend.
    const float t = float(i + 1) / kBlock;
    for (int r = 0; r < 2; ++r) {
      const int scale = r == 0 ? 10 : 13;
      const float old = s.reflections.read(before * scale / 10);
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
  s.fresh = false;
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

  for (auto& s : sources_)
    if (s.active) render(s);
  resetPending_ = false;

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
  limiter_.process(left, right, kBlock);
}
