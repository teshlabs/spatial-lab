#pragma once
#include <algorithm>
#include <cmath>
#include "../../core/math.h"

// What a delay line loses on each pass, by pitch: a flat gain and four first-order shelves,
// solved so that the whole has the wanted level at five frequencies.
namespace harmattan {

class Loss {
 public:
  void clear() {
    for (float& v : state_) v = 0;
    left_ = 0;
    now_ = to_;
  }

  // `db` is the gain wanted at each of the five `hz`, all at or below 0. The filter glides there,
  // or jumps before its first sample.
  void design(const float db[5], const float hz[5], bool jump) {
    if (std::all_of(db, db + 5, [](float v) { return v == 0; })) {
      to_ = Terms{};   // nothing is lost
    } else {
      float cosines[5], sines[5];
      for (int j = 0; j < 5; ++j) {
        cosines[j] = std::cos(6.2831853f * hz[j] / 48000);
        sines[j] = std::sin(6.2831853f * hz[j] / 48000);
      }
      float shelf[4], flat = db[0];
      for (int k = 0; k < 4; ++k) shelf[k] = db[k + 1] - db[k];
      for (int round = 0; round < 24; ++round) {
        shape(shelf);
        float error[5], worst = 0;
        for (int j = 0; j < 5; ++j) {
          error[j] = db[j] - flat - response(cosines[j], sines[j]);
          worst = std::max(worst, std::fabs(error[j]));
        }
        if (worst < 0.02f) break;
        flat += 0.6f * error[0];
        for (int k = 0; k < 4; ++k) shelf[k] += 0.6f * (error[k + 1] - error[k]);
        for (float& s : shelf) s = std::min(30.f, std::max(-30.f, s));
      }
      shape(shelf);
      // The loop must lose something at every pitch.
      float most = std::max(response(1, 0), response(-1, 0));
      for (float w = 0.003f; w < 3; w *= 1.4f) most = std::max(most, response(std::cos(w), std::sin(w)));
      to_.flat = dbToGain(std::min(flat, -most - 0.01f));
    }
    if (jump) {
      now_ = to_;
      left_ = 0;
      return;
    }
    left_ = kGlide;
    for (int k = 0; k < 4; ++k) {
      step_.b0[k] = (to_.b0[k] - now_.b0[k]) / kGlide;
      step_.b1[k] = (to_.b1[k] - now_.b1[k]) / kGlide;
      step_.a1[k] = (to_.a1[k] - now_.a1[k]) / kGlide;
    }
    step_.flat = (to_.flat - now_.flat) / kGlide;
  }

  float tick(float x) {
    if (left_ > 0) {
      --left_;
      for (int k = 0; k < 4; ++k) {
        now_.b0[k] += step_.b0[k];
        now_.b1[k] += step_.b1[k];
        now_.a1[k] += step_.a1[k];
      }
      now_.flat += step_.flat;
      if (left_ == 0) now_ = to_;
    }
    for (int k = 0; k < 4; ++k) {
      const float y = now_.b0[k] * x + state_[k];
      state_[k] = now_.b1[k] * x - now_.a1[k] * y;
      x = y;
    }
    return now_.flat * x;
  }

  void flush() {
    for (float& v : state_)
      if (!(std::fabs(v) > 1e-18f)) v = 0;
  }

 private:
  static constexpr int kGlide = 1024;
  struct Terms {
    float b0[4] = {1, 1, 1, 1}, b1[4] = {}, a1[4] = {}, flat = 1;
  };

  // First-order high shelves of the given gains, half way at 200, 800, 2800 and 7000 Hz.
  void shape(const float shelf[4]) {
    // tan(pi * corner / 48000)
    static constexpr float kCorners[4] = {0.013090f, 0.052408f, 0.185762f, 0.492386f};
    for (int k = 0; k < 4; ++k) {
      const float a = dbToGain(0.5f * shelf[k]), t = kCorners[k];
      const float down = 1 / a + t;
      to_.b0[k] = (a + t) / down;
      to_.b1[k] = (t - a) / down;
      to_.a1[k] = (t - 1 / a) / down;
    }
  }

  // Of the shelves alone, in dB, at the pitch whose angle per sample has this cosine and sine.
  float response(float c, float s) const {
    float top = 1, bottom = 1;
    for (int k = 0; k < 4; ++k) {
      const float nr = to_.b0[k] + to_.b1[k] * c, ni = to_.b1[k] * s;
      const float dr = 1 + to_.a1[k] * c, di = to_.a1[k] * s;
      top *= nr * nr + ni * ni;
      bottom *= dr * dr + di * di;
    }
    return 10 * std::log10(top / bottom);
  }

  Terms now_, to_, step_;
  float state_[4] = {};
  int left_ = 0;
};

}  // namespace harmattan
