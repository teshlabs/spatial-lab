#pragma once
#include <algorithm>
#include <atomic>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <stdexcept>
#include <vector>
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
      for (const float x : {left[i], right[i]}) {
        const long v = std::max(-8388608L, std::min(8388607L, std::lround(double(x) * 8388608)));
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

}  // namespace render
