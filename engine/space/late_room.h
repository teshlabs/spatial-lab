#pragma once
// The late part of the room's tail, convolved in long blocks so that it can run on another
// thread. It starts 3072 taps in, so the result for a block of input is wanted 2048 samples
// (43 ms) after that block is complete. The result is the same as the engine's own short blocks
// would give, to within rounding.
#include <algorithm>
#include "convolver.h"

class LateRoom {
 public:
  static constexpr int kBlockSize = 1024;
  static constexpr int kStart = 3072;   // the first tap of the room filters it covers
  static constexpr int kBanks = 2;      // the whole tail, and the shorter one
  using Filters = PartitionedField<kBlockSize, kBanks>;

  explicit LateRoom(int taps) : filters_(taps - kStart) {}

  // `taps` is the whole room filter from its start; only what lies past kStart is kept.
  void setFilter(int bank, int channel, int ear, const float* taps, int length) {
    filters_.setFilter(fft_, bank, channel, ear, taps + kStart, std::max(0, length - kStart));
  }

  void reset() {
    filters_.reset();
    quiet_ = 0;
  }

  // One long block of the room bus in, the late tail out: the part of the sound that belongs
  // kStart samples after the input.
  void process(int bank, const float in[kField][kBlockSize], float left[kBlockSize], float right[kBlockSize]) {
    const bool silent = std::all_of(&in[0][0], &in[0][0] + kField * kBlockSize, [](float v) { return v == 0; });
    quiet_ = silent ? std::min(quiet_ + 1, filters_.partitions() + 1) : 0;
    float spectrum[2][Filters::kStride] = {};
    // Silent longer than the filter is long, it holds only zeros.
    if (quiet_ <= filters_.partitions()) {
      filters_.push(fft_, in);
      filters_.accumulate(bank, spectrum, filters_.partitions());
    }
    float* out[2] = {left, right};
    for (int ear = 0; ear < 2; ++ear) {
      float time[Filters::kSize];
      fft_.inverse(spectrum[ear], spectrum[ear] + Filters::kPad, time);
      std::copy(time + kBlockSize, time + Filters::kSize, out[ear]);
    }
  }

 private:
  Filters::Transform fft_;
  Filters filters_;
  int quiet_ = 0;
};
