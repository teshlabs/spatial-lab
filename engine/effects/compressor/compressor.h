#pragma once
#include "../../core/math.h"


// one compressor, three characters.
struct Compressor {
  enum Type { Clean, Fet, Opto } type = Clean;
  float T = -20, R = 4, knee = 6, attMs = 10, relMs = 120, fs = 48000;
  float fast = 0, slow = 0, lastOut = 0;
  float coef(float ms) const { return std::exp(-1.f / (0.001f * ms * fs)); }
  float curve(float x) const {                     // dB in -> dB of reduction
    const float over = x - T, s = 1 - 1 / R;
    if (2 * over <= -knee) return 0;
    if (2 * over < knee) { const float k = over + knee / 2; return s * k * k / (2 * knee); }
    return s * over;
  }
  float curveFeedback(float y) const {             // same ratio, read from the output
    const float over = y - T;
    return over > 0 ? (R - 1) * over : 0;
  }
  // Advances the detector by one sample of the given level and returns the reduction in dB.
  float reduce(float level) {
    // Feedback: the detector listens to what already came out, as the FET design does.
    const float want = type == Fet ? curveFeedback(gainToDb(std::fabs(lastOut)))
                                   : curve(gainToDb(level));
    if (type == Opto) {
      // A photocell lets go in two stages: quickly at first, then slowly.
      // The slow part only charges up after long compression, so it has memory.
      fast = want > fast ? want + (fast - want) * coef(10) : want + (fast - want) * coef(60);
      slow = want > slow ? want + (slow - want) * coef(400) : want + (slow - want) * coef(2500);
      return 0.5f * fast + 0.5f * slow;
    }
    fast = want + (fast - want) * coef(want > fast ? attMs : relMs);
    return fast;
  }
  float tick(float x) {
    lastOut = x * dbToGain(-reduce(std::fabs(x)));
    return lastOut;
  }
  // Both sides of a stereo sound get the same gain, so the image does not move.
  void tick(float& l, float& r) {
    const float peak = std::max(std::fabs(l), std::fabs(r));
    const float gain = dbToGain(-reduce(peak));
    lastOut = peak * gain;
    l *= gain;
    r *= gain;
  }
};
