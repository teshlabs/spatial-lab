// The loudness meter against levels BS.1770 defines.
#include <vector>
#include "../effects/meters/delivery.h"
#include "check.h"

static std::vector<float> sine(double db, double seconds) {
  std::vector<float> x(size_t(48000 * seconds));
  const double a = std::pow(10, db / 20);
  for (size_t i = 0; i < x.size(); ++i) x[i] = float(a * std::sin(2 * 3.141592653589793 * 997 * double(i) / 48000));
  return x;
}

static void push(LoudnessMeter& m, const std::vector<float>& l, const std::vector<float>& r) {
  for (size_t at = 0; at < l.size(); at += 128) {
    const int n = int(std::min<size_t>(128, l.size() - at));
    m.push(l.data() + at, r.data() + at, n);
  }
}

int main() {
  const auto full = sine(0, 5), quiet = sine(-23, 5), silence = std::vector<float>(48000 * 5);
  LoudnessMeter one, both, gated, verySoft, empty;
  push(one, full, silence);
  near("a full-scale 997 Hz sine in one channel is -3.01 LUFS", one.integrated(), -3.01, 0.02);
  push(both, quiet, quiet);
  near("at -23 dBFS in both channels it is -23 LUFS", both.integrated(), -23, 0.02);
  push(gated, quiet, quiet);
  push(gated, silence, silence);
  // 47 windows of tone and three that straddle the join with 3/4, 1/2 and 1/4 of it.
  const double straddle = 10 * std::log10(48.5 / 50);
  near("silence after it is gated out", gated.integrated(), -23 + straddle, 0.02);
  const auto faint = sine(-50, 5);
  push(verySoft, quiet, quiet);
  push(verySoft, faint, faint);
  near("so are passages more than 10 LU below the rest", verySoft.integrated(), -23 + straddle, 0.02);
  expect(std::isinf(empty.integrated()) && empty.integrated() < 0, "nothing measured is minus infinity");

  LoudnessMeter split;
  const auto piece = sine(-23, 0.3);
  for (int i = 0; i < 4; ++i) { push(split, piece, piece); split.restart(); }
  expect(std::isinf(split.integrated()), "no window spans a restart");
  // 5.1: a surround counts 1.5 dB over the front, and the LFE not at all.
  DeliveryMeter front, side, low;
  const auto put = [&](DeliveryMeter& m, int where) {
    for (size_t at = 0; at + 128 <= quiet.size(); at += 128) {
      const float* channels[6];
      for (int c = 0; c < 6; ++c) channels[c] = (c == where ? quiet.data() : silence.data()) + at;
      m.push(channels, 6, 128);
    }
  };
  put(front, 0);
  put(side, 4);
  put(low, 3);
  near("a -23 dBFS sine in the left speaker is -26.01 LUFS", front.loudness(), -26.01, 0.02);
  near("in a surround it is 1.49 dB louder", side.loudness() - front.loudness(), 1.49, 0.01);
  near("and its true peak is its level", front.peak(), -23, 0.05);
  expect(std::isinf(low.loudness()), "the LFE adds nothing to loudness");
  return result();
}
