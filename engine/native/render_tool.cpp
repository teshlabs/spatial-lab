// Plays a file of records through the native host, without a device, and writes what comes out.
// app/test/native.test.ts compares it with the browser's engine.
//
// Usage: render_native <audio folder> <records> <frames> <out: interleaved floats>
#include <cstdio>
#include <cstdlib>
#include <vector>
#include "host.h"

int main(int argc, char** argv) {
  if (argc != 5) return 2;
  FILE* in = std::fopen(argv[2], "rb");
  if (!in) return 1;
  std::vector<uint8_t> records;
  uint8_t piece[1 << 16];
  for (size_t n; (n = std::fread(piece, 1, sizeof piece, in)) > 0;) records.insert(records.end(), piece, piece + n);
  std::fclose(in);
  native::Host host(argv[1]);
  host.send(records.data(), records.size());
  const long frames = std::atol(argv[3]);
  std::vector<float> out;
  out.reserve(size_t(frames) * 2);
  float left[native::kBlock], right[native::kBlock];
  for (long at = 0; at < frames; at += native::kBlock) {
    host.waitForAudio();
    host.render(left, right, native::kBlock);
    for (int i = 0; i < native::kBlock; ++i) out.push_back(left[i]), out.push_back(right[i]);
  }
  const native::Report report = host.report();
  std::printf("stalls %d\n", report.stalls);
  FILE* to = std::fopen(argv[4], "wb");
  if (!to) return 1;
  std::fwrite(out.data(), sizeof(float), out.size(), to);
  return std::fclose(to) ? 1 : 0;
}
