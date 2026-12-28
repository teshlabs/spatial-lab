#pragma once
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <stdexcept>
#include <string>
#include <utility>
#include <vector>
#include "../core/dither.h"
#include "../effects/meters/delivery.h"
#include "host.h"

// A two-channel render of a song to a 24-bit WAV, the same file app/src/export/render.ts makes:
// the records the app sends, played by a host of its own from the first frame to half a second
// past the end.
namespace render {

constexpr int kRate = 48000;
constexpr int kTail = kRate / 2;

struct Report {
  double lufs = 0, peak = 0;
};

struct Cancelled : std::runtime_error {
  Cancelled() : std::runtime_error("cancelled") {}
};

namespace detail {

inline void text(std::vector<uint8_t>& out, const char* s) { out.insert(out.end(), s, s + 4); }
inline void number(std::vector<uint8_t>& out, uint64_t v, int bytes) {
  for (int i = 0; i < bytes; ++i) out.push_back(uint8_t(v >> (8 * i)));
}

// What goes after the samples: who made the file.
inline std::vector<uint8_t> tail() {
  static const char kBy[] = "Spatial Lab by Tesh Labs";
  std::vector<uint8_t> out;
  text(out, "LIST"), number(out, 4 + 8 + sizeof kBy + (sizeof kBy & 1), 4);
  text(out, "INFO"), text(out, "ISFT"), number(out, sizeof kBy, 4);
  out.insert(out.end(), kBy, kBy + sizeof kBy);
  if (sizeof kBy & 1) out.push_back(0);
  return out;
}

inline std::vector<uint8_t> head(uint64_t frames, size_t after) {
  const uint64_t bytes = frames * 6;
  uint64_t size = 4 + 24 + 8 + bytes + after;
  const bool longer = size > 0xffffffffu;
  std::vector<uint8_t> out;
  text(out, longer ? "RF64" : "RIFF"), number(out, longer ? 0xffffffffu : size, 4), text(out, "WAVE");
  if (longer) {
    text(out, "ds64"), number(out, 28, 4), number(out, size + 36, 8), number(out, bytes, 8), number(out, frames, 8), number(out, 0, 4);
  }
  text(out, "fmt "), number(out, 16, 4), number(out, 1, 2), number(out, 2, 2);
  number(out, kRate, 4), number(out, kRate * 6, 4), number(out, 6, 2), number(out, 24, 2);
  text(out, "data"), number(out, longer ? 0xffffffffu : bytes, 4);
  return out;
}

}  // namespace detail

// `host` must be offline() and already sent the song and play. `length` is the song's, in frames.
// With no file it only measures.
inline Report stereo(native::Host& host, long long length, std::FILE* to, std::atomic<float>& done, const std::atomic<bool>& cancel) {
  const long long frames = length + kTail;
  const auto put = [to](const std::vector<uint8_t>& bytes) {
    if (to && std::fwrite(bytes.data(), 1, bytes.size(), to) != bytes.size()) throw std::runtime_error("the phone has no room left");
  };
  const std::vector<uint8_t> tail = detail::tail();
  put(detail::head(uint64_t(frames), tail.size()));

  DeliveryMeter meter;
  std::vector<uint8_t> out;
  float left[native::kBlock], right[native::kBlock];
  int late = -1;
  for (long long at = 0;; at += native::kBlock) {
    if (cancel) throw Cancelled();
    host.waitForAudio();
    host.render(left, right, native::kBlock);
    // Known once the first block has taken the song's settings.
    if (late < 0) late = host.latency();
    const float* both[2] = {left, right};
    meter.push(both, 2, native::kBlock);
    for (int i = 0; i < native::kBlock; ++i) {
      const long long frame = at + i - late;
      if (frame < 0 || frame >= frames) continue;
      for (int c = 0; c < 2; ++c) {
        const double noise = host.dithered() ? dither(uint32_t(frame), uint32_t(c)) : 0;
        // Halves go up, as JavaScript rounds them.
        const double x = c ? right[i] : left[i];
        const long v = long(std::max(-8388608.0, std::min(8388607.0, std::floor(x * 8388608 + noise + 0.5))));
        out.push_back(uint8_t(v)), out.push_back(uint8_t(v >> 8)), out.push_back(uint8_t(v >> 16));
      }
    }
    if (out.size() >= size_t(kRate) * 6) {
      put(out);
      out.clear();
      done = float(std::min(1.0, double(at) / double(frames)));
    }
    if (at >= frames + late) break;
  }
  put(out);
  put(tail);
  done = 1;
  return {meter.loudness(), meter.peak()};
}

// A render for speakers or of objects is two passes, as app/src/export/surround.ts makes it: the
// first finds the peak and, for objects, which are heard and where each is; the page settles the
// gain and the file's two ends from that, and the second writes. A third, run beside the first,
// measures the 5.1 version for a delivery.
struct Surround {
  enum Pass { kLook, kCheck, kWrite };
  int pass = kLook;
  int feed = 1;                      // Engine::Feed
  int outputs = 0;                   // feed channels the peak is looked for in
  std::vector<int> bedded;           // sources mixed into the bed
  std::vector<int> channels;         // of each source, for a first pass of objects
  std::vector<std::pair<int, int>> out;  // the file's channels: a source, or -1 for the feed, and which
  double gain = 1;
  std::vector<int> limiter;          // the linked limiter's gain at each segment's edge, in billionths
  std::vector<uint8_t> head, tail;
};

constexpr int kSegment = 512;       // samples that share one peak, as in app/src/export/limiter.ts
constexpr int kObjectsFeed = 2;    // Engine::Feed::Objects, as the records number it
constexpr int kPlaceStep = 2400;   // how often an object's place is written down

// Answers with what the pass found, as JSON without its braces' "done".
inline std::string surround(native::Host& host, long long length, const Surround& s, std::FILE* to, std::atomic<float>& done,
                            const std::atomic<bool>& cancel) {
  const long long frames = length + kTail;
  const auto put = [to](const std::vector<uint8_t>& bytes) {
    if (to && std::fwrite(bytes.data(), 1, bytes.size(), to) != bytes.size()) throw std::runtime_error("the phone has no room left");
  };
  host.feed(s.feed, s.bedded);
  struct Place {
    long long frame;
    double azimuth, elevation;
    bool boxed;
    double x, y, z;   // of a sound placed in the room
  };
  std::vector<std::vector<Place>> places(s.channels.size() * 2);
  std::vector<bool> heard(s.channels.size());
  double peak = 0;
  std::vector<double> peaks;         // the highest level in each segment (app/src/export/limiter.ts)
  const auto seen = [&peaks](long long at, double level) {
    const size_t k = size_t(at / kSegment);
    if (peaks.size() <= k) peaks.resize(k + 1);
    peaks[k] = std::max(peaks[k], level);
  };
  DeliveryMeter meter;
  std::vector<uint8_t> out;
  float left[native::kBlock], right[native::kBlock];
  const auto loudest = [](const float* x) {
    double most = 0;
    for (int i = 0; i < native::kBlock; ++i) most = std::max(most, double(std::fabs(x[i])));
    return most;
  };
  if (s.pass == Surround::kWrite) put(s.head);
  for (long long at = 0; at < frames; at += native::kBlock) {
    if (cancel) throw Cancelled();
    host.waitForAudio();
    host.render(left, right, native::kBlock);
    if (s.pass == Surround::kCheck) {
      const float* six[6];
      for (int c = 0; c < 6; ++c) six[c] = host.fed(c);
      meter.push(six, 6, native::kBlock);
      seen(at, meter.takePeak());
    } else if (s.pass == Surround::kLook) {
      double most = 0;
      for (int c = 0; c < s.outputs; ++c) most = std::max(most, loudest(host.fed(c)));
      for (size_t i = 0; i < s.channels.size(); ++i) {
        for (int c = 0; c < s.channels[i]; ++c) {
          const double level = loudest(host.object(int(i), c));
          most = std::max(most, level);
          if (level > 1e-6) heard[i] = true;
          if (at % kPlaceStep >= native::kBlock) continue;
          const float* where = host.objectPlace(int(i), c);
          std::vector<Place>& kept = places[2 * i + c];
          const bool boxed = where[2] != 0;
          const bool moved = kept.empty() || (boxed ? std::max({std::fabs(kept.back().x - where[3]), std::fabs(kept.back().y - where[4]),
                                                                 std::fabs(kept.back().z - where[5])}) >= 0.001
                                                     : std::fabs(kept.back().azimuth - where[0]) >= 0.05 ||
                                                           std::fabs(kept.back().elevation - where[1]) >= 0.05);
          if (moved) kept.push_back({at / kPlaceStep * kPlaceStep, where[0], where[1], boxed, where[3], where[4], where[5]});
        }
      }
      peak = std::max(peak, most);
      if (s.feed == kObjectsFeed) seen(at, most);
    } else {
      std::vector<const float*> from;
      for (const auto& [source, c] : s.out) from.push_back(source < 0 ? host.fed(c) : host.object(source, c));
      const int count = int(std::min<long long>(native::kBlock, frames - at));
      for (int i = 0; i < count; ++i) {
        double gain = s.gain;
        if (s.limiter.size() > 1) {
          const size_t k = std::min(size_t((at + i) / kSegment), s.limiter.size() - 2);
          const double from = s.limiter[k] * 1e-9, to = s.limiter[k + 1] * 1e-9;
          gain *= from + (to - from) * double(at + i - (long long)k * kSegment) / kSegment;
        }
        for (size_t c = 0; c < from.size(); ++c) {
          const double noise = host.dithered() ? dither(uint32_t(at + i), uint32_t(c)) : 0;
          const double v = std::max(-8388608.0, std::min(8388607.0, std::floor(double(from[c][i]) * gain * 8388608 + noise + 0.5)));
          const long whole = long(v);
          out.push_back(uint8_t(whole)), out.push_back(uint8_t(whole >> 8)), out.push_back(uint8_t(whole >> 16));
        }
      }
      if (out.size() >= size_t(1) << 18) {
        put(out);
        out.clear();
      }
    }
    if (at % (kRate / 4) < native::kBlock) done = float(double(at) / double(frames));
  }
  host.feed(0, {});
  char text[96];
  const auto levels = [&peaks, &text] {
    std::string out = ",\"peaks\":[";
    for (size_t k = 0; k < peaks.size(); ++k) {
      std::snprintf(text, sizeof text, "%s%.9g", k ? "," : "", peaks[k]);
      out += text;
    }
    return out + "]";
  };
  if (s.pass == Surround::kCheck) {
    const auto finite = [](double v) { return v > -1e30 && v < 1e30 ? v : -200.0; };
    std::snprintf(text, sizeof text, "\"lufs\":%.9g,\"peak\":%.9g", finite(meter.loudness()), finite(meter.peak()));
    const std::string said = text;
    return said + levels();
  }
  if (s.pass == Surround::kWrite) {
    put(out);
    put(s.tail);
    return "\"written\":1";
  }
  std::snprintf(text, sizeof text, "\"peak\":%.17g,\"heard\":[", peak);
  std::string found = text;
  bool first = true;
  for (size_t i = 0; i < s.channels.size(); ++i) {
    if (!heard[i]) continue;
    found += std::string(first ? "" : ",") + "[" + std::to_string(i) + ",[";
    first = false;
    for (int c = 0; c < s.channels[i]; ++c) {
      found += c ? ",[" : "[";
      for (const Place& p : places[2 * i + c]) {
        std::snprintf(text, sizeof text, "%s[%lld,%.9g,%.9g", &p == &places[2 * i + c].front() ? "" : ",", p.frame, p.azimuth, p.elevation);
        found += text;
        if (p.boxed) {
          std::snprintf(text, sizeof text, ",%.9g,%.9g,%.9g", p.x, p.y, p.z);
          found += text;
        }
        found += "]";
      }
      found += "]";
    }
    found += "]]";
  }
  found += "]";
  return found + levels();
}

// The pass to make, written by the page as numbers: pass, feed, outputs, then three lists each
// led by its length: the bedded sources, each source's channels, and the file's channels as pairs.
inline bool parse(const std::string& numbers, Surround& s) {
  std::vector<int> n;
  int now = 0;
  bool minus = false, any = false;
  for (const char c : numbers + ",") {
    if (c == ',') {
      if (any) n.push_back(minus ? -now : now);
      now = 0, minus = any = false;
    } else if (c == '-') {
      minus = true;
    } else if (c >= '0' && c <= '9') {
      now = now * 10 + (c - '0'), any = true;
    } else {
      return false;
    }
  }
  size_t at = 3;
  const auto list = [&n, &at](std::vector<int>& into, int each) {
    if (at >= n.size() || n[at] < 0 || at + 1 + size_t(n[at]) * each > n.size()) return false;
    const size_t count = size_t(n[at]) * each;
    into.assign(n.begin() + long(at) + 1, n.begin() + long(at + 1 + count));
    at += 1 + count;
    return true;
  };
  std::vector<int> pairs;
  if (n.size() < 7 || !list(s.bedded, 1) || !list(s.channels, 1) || !list(pairs, 2) || !list(s.limiter, 1)) return false;
  s.pass = n[0], s.feed = n[1], s.outputs = n[2];
  for (size_t i = 0; i + 1 < pairs.size(); i += 2) s.out.emplace_back(pairs[i], pairs[i + 1]);
  return true;
}

}  // namespace render
