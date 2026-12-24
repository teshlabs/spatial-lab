#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>

// What pitch should be heard, hop by hop, from the pitch sung. Notes are numbered as MIDI numbers
// with fractions, so that 1 is a semitone.
namespace oriki {

constexpr int kHop = 256;                          // 5.3 ms
constexpr float kHopMs = 1000.f * kHop / 48000;

struct Settings {
  float speed = 24;       // ms to reach the note
  float human = 0.4f;     // how much slower on a note that is held
  float vibrato = 1;      // of the singer's own
  uint32_t notes = 0xfff; // which of the twelve may be sung, bit 0 for C
};

inline float noteOf(float period) { return 69 + 12 * std::log2(48000 / period / 440); }

// The nearest note that may be sung.
inline float nearest(float note, uint32_t notes) {
  const int below = int(std::floor(note));
  float best = note, gap = 1e9f;
  for (int n = below - 11; n <= below + 12; ++n)
    if ((notes >> (((n % 12) + 12) % 12)) & 1u) {
      const float d = std::fabs(float(n) - note);
      if (d < gap) { gap = d; best = float(n); }
    }
  return best;
}

class Tune {
 public:
  void clear() { *this = Tune(); }

  // The note to be heard for the note sung at this hop.
  float next(float sung, const Settings& s) {
    // A leap is a new note, not a bend of the old one.
    if (!singing_ || std::fabs(sung - centre_) > 1.2f) {
      const bool slid = singing_;
      centre_ = sung;
      if (!slid) correction_ = 0;
      else correction_ += last_ - sung;            // carries on from what was being heard
      target_ = nearest(sung, s.notes);
      held_ = 0;
    } else {
      centre_ += (sung - centre_) * (1 - std::exp(-kHopMs / 80));
    }
    singing_ = true;
    // Holds the note until another is clearly nearer, so that it does not flutter between two.
    const float other = nearest(centre_, s.notes);
    const bool allowed = (s.notes >> (((int(target_) % 12) + 12) % 12)) & 1u;
    if (other != target_ && (!allowed || std::fabs(other - centre_) + 0.2f < std::fabs(target_ - centre_))) {
      target_ = other;
      held_ = 0;
    }
    held_ += kHopMs;
    const float want = s.notes ? target_ - centre_ : 0;
    const float settled = std::min(1.f, std::max(0.f, (held_ - 150) / 300));
    const float time = s.speed + s.human * settled * 600;
    correction_ += (want - correction_) * (time > 0 ? 1 - std::exp(-kHopMs / time) : 1.f);
    if (!s.notes) correction_ = 0;
    last_ = centre_ + correction_;
    return last_ + s.vibrato * (sung - centre_);
  }

  // Silence or breath ends the note.
  void rest() { singing_ = false; }

 private:
  float centre_ = 0, correction_ = 0, target_ = 0, last_ = 0, held_ = 0;
  bool singing_ = false;
};

}  // namespace oriki
