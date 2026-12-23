#pragma once
#include "../../core/halfband.h"

// Runs a curve at 2 or 4 times the sample rate, so that the harmonics it makes above 24 kHz are
// removed instead of folding back.
class Oversampled {
 public:
  // Samples by which low frequencies come out late. The engine reads the sound this much
  // earlier, so nothing is heard to move.
  static constexpr int latency(int factor) { return factor == 4 ? 4 : 3; }
  static constexpr int kMaxLatency = 4;

  // Built once and shared.
  struct Filters {
    HalfbandDesign<8> first{0.03};   // between 48 and 96 kHz
    HalfbandDesign<4> second{0.2};   // between 96 and 192 kHz, where the slope can be gentle
  };

  void clear() {
    up_.clear();
    down_.clear();
    upMore_.clear();
    downMore_.clear();
  }

  // factor is 2 or 4. `curve` is called that many times, in order.
  template <class Curve>
  float tick(const Filters& f, int factor, float x, Curve curve) {
    float two[2];
    up_.up(f.first, x, two);
    if (factor == 4) {
      for (float& v : two) {
        float four[2];
        upMore_.up(f.second, v, four);
        four[0] = curve(four[0]);
        four[1] = curve(four[1]);
        v = downMore_.down(f.second, four[0], four[1]);
      }
    } else {
      two[0] = curve(two[0]);
      two[1] = curve(two[1]);
    }
    return down_.down(f.first, two[0], two[1]);
  }

 private:
  Halfband<8> up_, down_;
  Halfband<4> upMore_, downMore_;
};
