#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <functional>
#include <stdexcept>
#include <string>
#include <vector>
#include "../core/resampler.h"
#include "stored.h"

// Turns a picked file into a stored recording in one reading: 48 kHz, one copy, 16 or 24 bits as
// the file had them, mono if its two channels are the same, with the blocks its waveform is drawn
// from. app/src/import/convert.ts is the browser's way of doing the same.
namespace import {

constexpr int kRate = 48000;
constexpr int kPeakBlock = 256;   // as in app/src/session/peaks.ts
constexpr int kFrames = 16384;    // read or written at a time

struct Failed : std::runtime_error {
  using std::runtime_error::runtime_error;
};

struct Result {
  int channels = 1;
  long long frames = 0;
  stored::Kind kind = stored::Kind::kShort;
  std::vector<uint8_t> peaks;
};

// Takes a file's samples as they come and writes the stored recording at `base` plus its
// extension. A writer dropped before finish() leaves no file behind.
class Writer {
 public:
  explicit Writer(std::string base) : base_(std::move(base)) {}
  Writer(const Writer&) = delete;
  ~Writer() {
    if (file_) std::fclose(file_);
    if (!done_ && !path_.empty()) std::remove(path_.c_str());
  }

  // `source` is what the file held: 16 bits or fewer, 24 or 32, or floating point.
  void begin(int rate, int channels, stored::Kind source) {
    if (channels < 1 || channels > 2) throw Failed("has " + std::to_string(channels) + " channels; export it as mono or stereo");
    if (rate < 8000 || rate > 384000) throw Failed("unsupported sample rate " + std::to_string(rate) + " Hz");
    in_ = channels;
    resample_ = rate != kRate;
    // A converted 16-bit file is kept in 24 bits, so that the conversion is not rounded away.
    result_.kind = source == stored::Kind::kFloat ? source : resample_ ? stored::Kind::kPacked : source;
    path_ = base_ + stored::extension(result_.kind);
    file_ = std::fopen(path_.c_str(), "w+b");
    if (!file_) throw Failed("the file could not be kept");
    if (resample_) converters_.assign(1, Resampler(rate, kRate));
  }

  // Interleaved frames of the file, each sample within one of full scale.
  void push(const float* samples, int frames) {
    if (in_ == 2 && result_.channels == 1) {
      // The mono test, made on the one reading: the first frame that differs turns what has
      // been written so far into two equal channels, and the rest follows as stereo.
      int same = 0;
      while (same < frames && std::fabs(samples[2 * same] - samples[2 * same + 1]) <= 1e-4f) ++same;
      if (same < frames) {
        take(samples, same);
        widen();
        take(samples + 2 * same, frames - same);
        return;
      }
    }
    take(samples, frames);
  }

  Result finish() {
    if (resample_) {
      std::vector<float> out[2];
      for (size_t c = 0; c < converters_.size(); ++c) converters_[c].finish(out[c]);
      write(out);
    }
    if (result_.frames == 0) throw Failed("the file has no audio in it");
    if (held_) result_.peaks.push_back(peak(highest_));
    const bool whole = std::fflush(file_) == 0;
    const bool closed = std::fclose(file_) == 0;
    file_ = nullptr;
    if (!whole || !closed) throw Failed(kFull);
    done_ = true;
    return result_;
  }

  const std::string& path() const { return path_; }

 private:
  static constexpr const char* kFull = "the phone has no room left";

  static uint8_t peak(float level) { return uint8_t(std::lround(255 * std::sqrt(std::min(1.f, level)))); }

  // Frames of the file into the channels being kept, through the converters if there are any.
  void take(const float* samples, int frames) {
    if (!frames) return;
    std::vector<float> out[2];
    for (int c = 0; c < result_.channels; ++c) {
      part_.resize(size_t(frames));
      for (int i = 0; i < frames; ++i) part_[size_t(i)] = samples[i * in_ + c];
      if (resample_) converters_[size_t(c)].process(part_.data(), frames, out[c]);
      else out[c] = part_;
    }
    write(out);
  }

  void write(const std::vector<float> (&parts)[2]) {
    const int channels = result_.channels, width = stored::width(result_.kind);
    const size_t frames = parts[0].size();
    bytes_.resize(frames * channels * width);
    uint8_t* at = bytes_.data();
    for (size_t i = 0; i < frames; ++i) {
      for (int c = 0; c < channels; ++c, at += width) {
        const float v = parts[c][i];
        stored::put(result_.kind, at, v);
        highest_ = std::max(highest_, std::fabs(v));
      }
      if (++held_ == kPeakBlock) {
        result_.peaks.push_back(peak(highest_));
        highest_ = 0;
        held_ = 0;
      }
    }
    if (std::fwrite(bytes_.data(), 1, bytes_.size(), file_) != bytes_.size()) throw Failed(kFull);
    result_.frames += static_cast<long long>(frames);
  }

  // Writes the mono recording so far again as two channels, from its end back, in place.
  void widen() {
    result_.channels = 2;
    // Until now the two were the same, so the second converter is where the first is.
    if (resample_) converters_.push_back(converters_[0]);
    const int width = stored::width(result_.kind);
    std::vector<uint8_t> mono, stereo;
    for (long long end = result_.frames; end > 0;) {
      const long long from = std::max(0LL, end - kFrames);
      const size_t n = size_t(end - from);
      mono.resize(n * width);
      stereo.resize(2 * n * width);
      if (std::fseek(file_, long(from * width), SEEK_SET) || std::fread(mono.data(), width, n, file_) != n) throw Failed("the file could not be read back");
      for (size_t i = 0; i < n; ++i)
        for (int c = 0; c < 2; ++c) std::memcpy(&stereo[(2 * i + c) * width], &mono[i * width], width);
      if (std::fseek(file_, long(2 * from * width), SEEK_SET) || std::fwrite(stereo.data(), 1, stereo.size(), file_) != stereo.size()) throw Failed(kFull);
      end = from;
    }
    if (std::fseek(file_, 0, SEEK_END)) throw Failed("the file could not be kept");
  }

  std::string base_, path_;
  std::FILE* file_ = nullptr;
  bool done_ = false, resample_ = false;
  int in_ = 1;
  Result result_;
  std::vector<Resampler> converters_;
  std::vector<float> part_;
  std::vector<uint8_t> bytes_;
  float highest_ = 0;
  int held_ = 0;
};

namespace detail {
inline uint32_t le32(const uint8_t* p) { return p[0] | p[1] << 8 | p[2] << 16 | uint32_t(p[3]) << 24; }
inline uint16_t le16(const uint8_t* p) { return uint16_t(p[0] | p[1] << 8); }
}  // namespace detail

// Reads a WAV (or RF64, BW64) from `file` into `out`, telling `progress` how far it has come.
// It reads forwards only, so the file may be a pipe from another app.
inline void readWav(std::FILE* file, Writer& out, const std::function<void(float)>& progress) {
  using detail::le16;
  using detail::le32;
  const auto need = [file](uint8_t* to, size_t n) {
    if (std::fread(to, 1, n, file) != n) throw Failed("damaged WAV header");
  };
  const auto skip = [file](uint64_t n) {
    uint8_t piece[4096];
    while (n) {
      const size_t got = std::fread(piece, 1, size_t(std::min<uint64_t>(n, sizeof piece)), file);
      if (!got) return;
      n -= got;
    }
  };
  uint8_t head[40];
  need(head, 12);
  if ((std::memcmp(head, "RIFF", 4) && std::memcmp(head, "RF64", 4) && std::memcmp(head, "BW64", 4)) || std::memcmp(head + 8, "WAVE", 4))
    throw Failed("not a WAV file");
  int tag = 0, channels = 0, bits = 0, rate = 0, align = 0;
  uint64_t longSize = 0;
  for (;;) {
    if (std::fread(head, 1, 8, file) != 8) throw Failed("the file has no audio in it");
    uint64_t size = le32(head + 4);
    if (!std::memcmp(head, "ds64", 4)) {
      if (size < 24) throw Failed("damaged WAV header");
      need(head, 24);
      longSize = le32(head + 8) | uint64_t(le32(head + 12)) << 32;
      skip(size + (size & 1) - 24);
    } else if (!std::memcmp(head, "fmt ", 4)) {
      const size_t n = size_t(std::min<uint64_t>(size, sizeof head));
      if (n < 16) throw Failed("damaged WAV header");
      need(head, n);
      tag = le16(head);
      if (tag == 0xfffe && n >= 26) tag = le16(head + 24);
      channels = le16(head + 2);
      rate = int(le32(head + 4));
      align = le16(head + 12);
      bits = le16(head + 14);
      const bool whole = tag == 1 && (bits == 8 || bits == 16 || bits == 24 || bits == 32);
      if (!whole && !(tag == 3 && (bits == 32 || bits == 64))) throw Failed("only PCM and float WAV files can be read");
      if (channels < 1 || align != channels * bits / 8) throw Failed("damaged WAV header");
      skip(size + (size & 1) - n);
    } else if (!std::memcmp(head, "data", 4)) {
      if (!align) throw Failed("damaged WAV header");
      if (size == 0xffffffffu && longSize) size = longSize;
      // Some recorders leave the size wrong: a size of nothing means what is in the file.
      if (size == 0) size = UINT64_MAX;
      const bool floating = tag == 3;
      out.begin(rate, channels, floating ? stored::Kind::kFloat : bits > 16 ? stored::Kind::kPacked : stored::Kind::kShort);
      const int width = bits / 8;
      std::vector<uint8_t> bytes(size_t(kFrames) * align);
      std::vector<float> samples(size_t(kFrames) * channels);
      uint64_t done = 0;
      while (done < size) {
        const size_t wanted = size_t(std::min<uint64_t>(size - done, bytes.size()));
        const size_t got = std::fread(bytes.data(), 1, wanted, file);
        const int frames = int(got / align);
        for (int i = 0; i < frames * channels; ++i) {
          const uint8_t* p = &bytes[size_t(i) * width];
          float v;
          if (floating && width == 4) {
            std::memcpy(&v, p, 4);
          } else if (floating) {
            double d;
            std::memcpy(&d, p, 8);
            v = float(d);
          } else if (width == 2) {
            v = float(int16_t(le16(p))) / 32768.f;
          } else if (width == 3) {
            v = float(int32_t(uint32_t(p[0]) << 8 | uint32_t(p[1]) << 16 | uint32_t(p[2]) << 24) >> 8) / 8388608.f;
          } else if (width == 4) {
            v = float(double(int32_t(le32(p))) / 2147483648.0);
          } else {
            v = float(p[0] - 128) / 128.f;
          }
          samples[size_t(i)] = std::fabs(v) < 1e4f ? v : 0.f;
        }
        if (frames) out.push(samples.data(), frames);
        done += got;
        if (size != UINT64_MAX) progress(float(double(done) / double(size)));
        if (got < wanted) break;
      }
      return;
    } else {
      skip(size + (size & 1));
    }
  }
}

}  // namespace import
