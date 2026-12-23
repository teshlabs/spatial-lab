#pragma once
#include <cstdint>
#include <cstring>
#include "check.h"

// Reads one of the 16-channel, 16-bit filter files into one channel after another.
inline std::vector<float> loadFilter(const char* name, int taps) {
  const std::string path = std::string(FILTER_DIR) + "/" + name;
  std::FILE* file = std::fopen(path.c_str(), "rb");
  if (!file) { std::printf("cannot open %s\n", path.c_str()); std::exit(1); }
  std::vector<uint8_t> bytes;
  for (int c; (c = std::fgetc(file)) != EOF;) bytes.push_back(uint8_t(c));
  std::fclose(file);
  size_t at = 12;
  while (at + 8 <= bytes.size()) {
    uint32_t size;
    std::memcpy(&size, &bytes[at + 4], 4);
    if (std::memcmp(&bytes[at], "data", 4) == 0) break;
    at += 8 + size + (size & 1);
  }
  at += 8;
  if (at + size_t(taps) * 32 > bytes.size()) { std::printf("%s is too short\n", path.c_str()); std::exit(1); }
  std::vector<float> out(size_t(taps) * 16);
  for (int i = 0; i < taps; ++i)
    for (int c = 0; c < 16; ++c) {
      int16_t v;
      std::memcpy(&v, &bytes[at + (size_t(i) * 16 + c) * 2], 2);
      out[size_t(c) * taps + i] = float(v) / 32768.f;
    }
  return out;
}

struct Filters {
  std::vector<float> directL = loadFilter("3oa_direct_l.wav", 256);
  std::vector<float> directR = loadFilter("3oa_direct_r.wav", 256);
  std::vector<float> ambientL = loadFilter("3oa_ambient_l.wav", 8192);
  std::vector<float> ambientR = loadFilter("3oa_ambient_r.wav", 8192);
};

// The files of third_party/sadie for one head.
struct HeadData {
  std::vector<float> directions = load<float>("directions.f32");
  std::vector<int16_t> taps;
  std::vector<float> field;
  float scale = 0;
  int count = int(directions.size() / 3);

  explicit HeadData(const std::string& name)
      : taps(load<int16_t>("head-" + name + ".s16")), field(load<float>("field-" + name + ".f32")) {
    std::FILE* file = std::fopen((std::string(HEAD_DIR) + "/heads.json").c_str(), "rb");
    std::string text;
    for (int c; file && (c = std::fgetc(file)) != EOF;) text += char(c);
    if (file) std::fclose(file);
    const size_t head = text.find("\"" + name + "\"");
    const size_t at = head == std::string::npos ? head : text.find("\"scale\":", head);
    if (at == std::string::npos) { std::printf("no scale for %s\n", name.c_str()); std::exit(1); }
    scale = std::strtof(text.c_str() + at + 8, nullptr);
  }

  template <typename T>
  static std::vector<T> load(const std::string& name) {
    std::FILE* file = std::fopen((std::string(HEAD_DIR) + "/" + name).c_str(), "rb");
    if (!file) { std::printf("cannot open %s\n", name.c_str()); std::exit(1); }
    std::vector<T> out;
    T value;
    while (std::fread(&value, sizeof value, 1, file) == 1) out.push_back(value);
    std::fclose(file);
    return out;
  }
};

inline const char* const kHeadNames[4] = {"D1", "H5", "H6", "H8"};
