// The importer against what the browser's converter does: the same samples, 16 or 24 bits kept,
// the mono test on the one reading, and nothing left behind when it fails.
#include <cstdint>
#include <cstdio>
#include <string>
#include "check.h"
#include "native/flac.h"
#include "native/importer.h"

namespace {

// A WAV of whole-number samples, `at(frame, channel)` giving each.
template <typename At>
void writeWav(const std::string& path, int rate, int channels, int bits, int frames, At at) {
  std::vector<uint8_t> out;
  const auto text = [&out](const char* s) { out.insert(out.end(), s, s + 4); };
  const auto number = [&out](uint32_t v, int n) {
    for (int i = 0; i < n; ++i) out.push_back(uint8_t(v >> (8 * i)));
  };
  const int align = channels * bits / 8;
  text("RIFF"), number(36 + frames * align, 4), text("WAVE"), text("fmt "), number(16, 4), number(1, 2), number(channels, 2);
  number(rate, 4), number(rate * align, 4), number(align, 2), number(bits, 2), text("data"), number(frames * align, 4);
  for (int i = 0; i < frames; ++i)
    for (int c = 0; c < channels; ++c) number(uint32_t(at(i, c)), bits / 8);
  std::FILE* f = std::fopen(path.c_str(), "wb");
  std::fwrite(out.data(), 1, out.size(), f);
  std::fclose(f);
}

import::Result bring(const std::string& wav, const std::string& base) {
  std::FILE* f = std::fopen(wav.c_str(), "rb");
  import::Writer writer(base);
  import::readWav(f, writer, [](float) {});
  std::fclose(f);
  return writer.finish();
}

std::vector<float> samples(const std::string& base, stored::Kind kind) {
  std::FILE* f = std::fopen((base + stored::extension(kind)).c_str(), "rb");
  if (!f) return {};
  std::vector<uint8_t> bytes;
  uint8_t piece[65536];
  for (size_t n; (n = std::fread(piece, 1, sizeof piece, f)) > 0;) bytes.insert(bytes.end(), piece, piece + n);
  std::fclose(f);
  std::vector<float> out(bytes.size() / stored::width(kind));
  stored::get(kind, bytes.data(), out.data(), out.size());
  return out;
}

int wave(int i, int step) { return (i * step % 60000) - 30000; }

}  // namespace

int main() {
  // Two different channels of 16 bits: every number as it was.
  writeWav("st16.wav", 48000, 2, 16, 40000, [](int i, int c) { return wave(i, c ? 97 : 131); });
  import::Result r = bring("st16.wav", "st16");
  expect(r.channels == 2 && r.frames == 40000 && r.kind == stored::Kind::kShort, "16-bit stereo is kept as 16-bit stereo");
  std::vector<float> got = samples("st16", r.kind);
  bool same = got.size() == 80000;
  for (int i = 0; same && i < 40000; ++i) same = got[2 * i] == wave(i, 131) / 32768.f && got[2 * i + 1] == wave(i, 97) / 32768.f;
  expect(same, "with the same samples");
  expect(r.peaks.size() == (40000 + 255) / 256, "and a peak for each block");

  // 24 bits, both channels the same: one is kept.
  writeWav("mono24.wav", 48000, 2, 24, 50000, [](int i, int) { return wave(i, 131) * 200; });
  r = bring("mono24.wav", "mono24");
  expect(r.channels == 1 && r.frames == 50000 && r.kind == stored::Kind::kPacked, "a dual mono file is kept as mono");
  got = samples("mono24", r.kind);
  same = got.size() == 50000;
  for (int i = 0; same && i < 50000; ++i) same = got[i] == wave(i, 131) * 200 / 8388608.f;
  expect(same, "with the same 24-bit samples");

  // Channels that part only late on: what was written as mono is written again as two.
  writeWav("late.wav", 48000, 2, 16, 70000, [](int i, int c) { return c && i >= 45000 ? wave(i, 97) : wave(i, 131); });
  r = bring("late.wav", "late");
  got = samples("late", r.kind);
  same = r.channels == 2 && got.size() == 140000;
  for (int i = 0; same && i < 70000; ++i)
    same = got[2 * i] == wave(i, 131) / 32768.f && got[2 * i + 1] == wave(i, i >= 45000 ? 97 : 131) / 32768.f;
  expect(same, "channels that differ only late on are both kept, sample for sample");

  // Another rate: converted as the browser's converter does, and held in 24 bits.
  writeWav("r44.wav", 44100, 2, 16, 44100, [](int i, int c) { return c && i >= 30000 ? wave(i, 97) : wave(i, 131); });
  r = bring("r44.wav", "r44");
  expect(r.channels == 2 && r.frames == 48000 && r.kind == stored::Kind::kPacked, "44.1 kHz becomes 48 kHz in 24 bits");
  got = samples("r44", r.kind);
  float worst = 0;
  for (int c = 0; c < 2; ++c) {
    Resampler whole(44100, 48000);
    std::vector<float> in(44100), out;
    for (int i = 0; i < 44100; ++i) in[i] = (c && i >= 30000 ? wave(i, 97) : wave(i, 131)) / 32768.f;
    whole.process(in.data(), 44100, out);
    whole.finish(out);
    for (size_t i = 0; i < out.size() && 2 * i + c < got.size(); ++i)
      worst = std::max(worst, std::fabs(got[2 * i + c] - std::max(-1.f, std::min(8388607.f / 8388608.f, out[i]))));
  }
  near("the furthest a converted sample is from the converter's own, in 24-bit steps", worst * 8388608, 0, 0.51);

  // FLAC of 24 bits gives what a WAV of the same samples gives. The sounds are the browser tests'.
  {
    const std::string sounds = SOUNDS;
    const import::Result wav = bring(sounds + "/flac.wav", "ref");
    std::FILE* f = std::fopen((sounds + "/flac.flac").c_str(), "rb");
    import::Writer writer("flac");
    import::readFlac(f, writer, [](float) {});
    std::fclose(f);
    const import::Result flac = writer.finish();
    expect(flac.kind == stored::Kind::kPacked && flac.channels == wav.channels && flac.frames == wav.frames, "a 24-bit FLAC is kept in 24 bits");
    const std::vector<float> a = samples("ref", wav.kind), b = samples("flac", flac.kind);
    expect(!a.empty() && a == b, "its samples are the WAV's");
    std::remove("ref.s24"), std::remove("flac.s24");
  }

  // A file that is not audio leaves nothing.
  std::FILE* bad = std::fopen("bad.wav", "wb");
  std::fputs("RIFF....WAVEfmt nonsense", bad);
  std::fclose(bad);
  bool threw = false;
  try {
    bring("bad.wav", "bad");
  } catch (const import::Failed&) {
    threw = true;
  }
  expect(threw && samples("bad", stored::Kind::kShort).empty(), "a damaged file is refused and leaves nothing");
  for (const char* name : {"st16.wav", "st16.s16", "mono24.wav", "mono24.s24", "late.wav", "late.s16", "r44.wav", "r44.s24", "bad.wav"})
    std::remove(name);
  return result();
}
