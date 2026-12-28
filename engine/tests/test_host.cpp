// The Android app's host: what it holds in memory for the biggest song.
#include <cstdint>
#include <cstring>
#include "check.h"
#include "native/host.h"
#include "native/protocol.h"

namespace {

// A song to load, laid out as app/src/native/node.ts writes it.
std::vector<uint8_t> song(int sounds, int channels, double frames) {
  std::vector<uint8_t> out;
  const auto put = [&out](const void* v, size_t n) {
    const auto* b = static_cast<const uint8_t*>(v);
    out.insert(out.end(), b, b + n);
  };
  const auto whole = [&put](int32_t v) { put(&v, 4); };
  const auto real = [&put](double v) { put(&v, 8); };
  whole(int32_t(wire::kLoad));
  whole(0);
  whole(1);
  whole(sounds);
  real(frames);
  for (int s = 0; s < sounds; ++s) {
    whole(channels);
    whole(1);
    whole(4);
    put("none", 4);
    for (const double v : {0.0, 0.0, frames, 1.0, 0.0, 0.0}) real(v);
  }
  const int32_t size = int32_t(out.size() - 8);
  std::memcpy(out.data() + 4, &size, 4);
  return out;
}

}  // namespace

int main() {
  native::Host host(".");
  const std::vector<uint8_t> records = song(128, 2, 10 * 60 * 48000.0);
  host.send(records.data(), records.size());
  expect(host.audioBytes() > 0 && host.audioBytes() < 60000000, "128 stereo sounds hold under 60 MB of audio");
  std::printf("      %.1f MB\n", double(host.audioBytes()) / 1e6);
  return result();
}
