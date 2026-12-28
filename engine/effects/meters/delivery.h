#pragma once
#include "loudness.h"
#include "true_peak.h"

// What a finished file is judged by: integrated loudness and the highest true peak, of a stereo
// pair or of 5.1 in the order L R C LFE Ls Rs. BS.1770 leaves the LFE out of loudness and counts
// the surrounds 1.5 dB up. Not for the audio thread.
class DeliveryMeter {
 public:
  void push(const float* const* channels, int count, int n) {
    static constexpr double kStereo[] = {1, 1};
    static constexpr double kSurround[] = {1, 1, 1, 0, 1.41, 1.41};
    loudness_.push(channels, count == 6 ? kSurround : kStereo, count, n);
    for (int c = 0; c < count; ++c) {
      peaks_[c].push(channels[c], n);
      block_ = std::max(block_, peaks_[c].take());
    }
    peak_ = std::max(peak_, block_);
  }

  double loudness() const { return loudness_.integrated(); }  // LUFS
  double peak() const { return 20 * std::log10(double(peak_)); }  // dBTP
  // The highest true peak since the last call, as a level.
  float takePeak() {
    const float p = block_;
    block_ = 0;
    return p;
  }

 private:
  LoudnessMeter loudness_;
  TruePeak peaks_[6];
  float peak_ = 0, block_ = 0;
};
