#pragma once
#include <cstdio>
#include <functional>
#include <memory>
#include <vector>
#include "importer.h"

#define DR_FLAC_IMPLEMENTATION
#define DR_FLAC_NO_STDIO
#include "../../third_party/dr_flac/dr_flac.h"

// A FLAC file into the writer, to the sample. Android reads FLAC too, but hands back 16 bits of a
// 24-bit file, so the app decodes it itself. Include in one file of a program only.
namespace import {

inline void readFlac(std::FILE* file, Writer& out, const std::function<void(float)>& progress) {
  const auto read = [](void* f, void* to, size_t n) { return std::fread(to, 1, n, static_cast<std::FILE*>(f)); };
  const auto seek = [](void* f, int offset, drflac_seek_origin origin) -> drflac_bool32 {
    return !std::fseek(static_cast<std::FILE*>(f), offset,
                       origin == DRFLAC_SEEK_SET ? SEEK_SET : origin == DRFLAC_SEEK_CUR ? SEEK_CUR : SEEK_END);
  };
  const auto tell = [](void* f, drflac_int64* at) -> drflac_bool32 {
    *at = std::ftell(static_cast<std::FILE*>(f));
    return *at >= 0;
  };
  const std::unique_ptr<drflac, void (*)(drflac*)> flac(drflac_open(read, seek, tell, file, nullptr), drflac_close);
  if (!flac) throw Failed("damaged FLAC file");
  const int channels = flac->channels;
  out.begin(int(flac->sampleRate), channels, flac->bitsPerSample > 16 ? stored::Kind::kPacked : stored::Kind::kShort);
  std::vector<drflac_int32> whole(size_t(kFrames) * channels);
  std::vector<float> samples(whole.size());
  uint64_t done = 0;
  while (const drflac_uint64 frames = drflac_read_pcm_frames_s32(flac.get(), kFrames, whole.data())) {
    for (size_t i = 0; i < size_t(frames) * channels; ++i) samples[i] = float(double(whole[i]) / 2147483648.0);
    out.push(samples.data(), int(frames));
    done += frames;
    if (flac->totalPCMFrameCount) progress(float(double(done) / double(flac->totalPCMFrameCount)));
  }
  if (!done) throw Failed("the file has no audio in it");
  if (flac->totalPCMFrameCount && done < flac->totalPCMFrameCount) throw Failed("the FLAC file is cut short");
}

}  // namespace import
