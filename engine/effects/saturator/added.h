#pragma once
#include "oversample.h"

// The distortion a stage adds to a signal, made at twice the rate, for a caller that keeps the
// signal itself untouched: at rest the output is then the input bit for bit. The added part
// comes out three samples late, which only matters to the harmonics.
class Added {
 public:
  void clear() {
    over_.clear();
    offset_ = 0;
    quiet_ = kRungOut;
  }

  // `curve` gives what is added to a value. `active` is false while it would add nothing.
  template <class Curve>
  float tick(const Oversampled::Filters& filters, bool active, float x, Curve curve) {
    // Once the filters have rung out they are left alone, rather than decaying for ever.
    quiet_ = active ? 0 : quiet_ < kRungOut ? quiet_ + 1 : kRungOut + 1;
    if (quiet_ > kRungOut) return 0;
    if (quiet_ == kRungOut) {
      clear();
      return 0;
    }
    const float added = over_.tick(filters, 2, x, curve);
    offset_ += 0.00065f * (added - offset_);   // a curve with an even part sits off centre
    return added - offset_;
  }

 private:
  static constexpr int kRungOut = 512;
  Oversampled over_;
  float offset_ = 0;
  int quiet_ = kRungOut;
};
