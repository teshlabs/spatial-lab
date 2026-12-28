#pragma once
#include <cstdint>
#include <cstring>

// What the web screens send the native engine: records of an operation, a length in bytes and
// that many bytes, padded to four. app/src/native/wire.ts writes them. Numbers are
// little-endian; a double sits on four bytes, so it is read by copying.
namespace wire {

enum Op : uint32_t {
  // Calls into the engine, as the browser's build of it takes them.
  kFilters = 1, kHead, kSource, kRemoveSource, kEffects, kPath, kLayout, kReverb, kSpace, kRemoveSpace,
  kMaster, kRoom, kShortFilters, kContourListen, kEnvironment,
  kSends, kBox, kRoomParts, kBody, kListenTo, kForgetLoudness, kListener, kOutputs, kSpeakerTrim, kSpeakerCheck, kDither,
  // The transport.
  kLoad = 32, kClips, kPlay, kPause, kSeek, kLoop, kLevel, kTimeline,
  // What happens after the engine.
  kMonitor = 64, kHearing, kOnce, kDraw,
};

class Reader {
 public:
  Reader(const uint8_t* data, size_t size) : at_(data), end_(data + size) {}
  template <typename T>
  T get() {
    T v{};
    if (size_t(end_ - at_) >= sizeof(T)) {
      std::memcpy(&v, at_, sizeof(T));
      at_ += sizeof(T);
    } else {
      at_ = end_;
    }
    return v;
  }
  int32_t i() { return get<int32_t>(); }
  float f() { return get<float>(); }
  double d() { return get<double>(); }
  // `count` values where they lie, or null if the record is too short for them.
  template <typename T>
  const T* span(size_t count) {
    const size_t bytes = (count * sizeof(T) + 3) & ~size_t(3);
    if (size_t(end_ - at_) < bytes) return nullptr;
    const T* p = reinterpret_cast<const T*>(at_);
    at_ += bytes;
    return p;
  }
  bool more() const { return at_ < end_; }
  size_t left() const { return size_t(end_ - at_); }
  const uint8_t* at() const { return at_; }

 private:
  const uint8_t* at_;
  const uint8_t* end_;
};

}  // namespace wire
