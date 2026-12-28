#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>

// How a recording is kept on the phone: interleaved samples with no header, the extension saying
// which kind. 32-bit float is what the page writes; an import keeps the file's own 16 or 24 bits.
namespace stored {

enum class Kind { kShort, kPacked, kFloat };

inline int width(Kind k) { return k == Kind::kShort ? 2 : k == Kind::kPacked ? 3 : 4; }

inline const char* extension(Kind k) { return k == Kind::kShort ? ".s16" : k == Kind::kPacked ? ".s24" : ".f32"; }

inline void put(Kind k, uint8_t* to, float v) {
  if (k == Kind::kFloat) {
    std::memcpy(to, &v, 4);
    return;
  }
  const float full = k == Kind::kShort ? 32768.f : 8388608.f;
  const long whole = std::lround(std::max(-full, std::min(full - 1, v * full)));
  to[0] = uint8_t(whole);
  to[1] = uint8_t(whole >> 8);
  if (k == Kind::kPacked) to[2] = uint8_t(whole >> 16);
}

// An open recording: the imported one of this name if there is one, else the page's float one.
struct File {
  std::FILE* file = nullptr;
  Kind kind = Kind::kFloat;
};

inline File open(const std::string& imported, const std::string& own, const std::string& id) {
  if (!imported.empty()) {
    for (const Kind k : {Kind::kShort, Kind::kPacked, Kind::kFloat}) {
      if (std::FILE* f = std::fopen((imported + "/" + id + extension(k)).c_str(), "rb")) return {f, k};
    }
  }
  return {std::fopen((own + "/" + id).c_str(), "rb"), Kind::kFloat};
}

// `count` samples as floats.
inline void get(Kind k, const uint8_t* from, float* to, size_t count) {
  if (k == Kind::kFloat) {
    std::memcpy(to, from, 4 * count);
  } else if (k == Kind::kShort) {
    for (size_t i = 0; i < count; ++i) to[i] = float(int16_t(from[2 * i] | from[2 * i + 1] << 8)) / 32768.f;
  } else {
    for (size_t i = 0; i < count; ++i) {
      const uint8_t* p = from + 3 * i;
      to[i] = float(int32_t(uint32_t(p[0]) << 8 | uint32_t(p[1]) << 16 | uint32_t(p[2]) << 24) >> 8) / 8388608.f;
    }
  }
}

}  // namespace stored
