#pragma once
#include <array>
#include "core/allpass.h"
#include "core/delay.h"
#include "core/fft.h"
#include "core/limiter.h"
#include "space/convolver.h"
#include "space/encode.h"
#include "space/layout.h"
#include "space/path.h"

enum class Mode { Dry, Near, Room, Wide };

struct SourceParams {
  float azimuth = 0;     // radians, positive is left
  float elevation = 0;   // radians, positive is up
  float distance = 1;    // metres
  float width = 0;       // radians between the two sides of a stereo or wide sound
  float gain = 1;        // fader, mute and solo already applied
  Mode mode = Mode::Near;
  bool lockLevel = false;
};

// The whole mix: every sound goes into one shared 16-channel field (or the dry stereo path),
// and the field is filtered to two ears once. process() never allocates.
//
// The host fills input(i, ch) for each sound, then calls process().
class Engine {
 public:
  // 32 sounds and the stereo mix they are compared with.
  static constexpr int kMaxSources = 33;
  static constexpr int kDirectTaps = 256;
  static constexpr int kMaxPathPoints = 256;
  static constexpr int kAmbientTaps = 8192;
  static constexpr int kDryDelay = 104;   // where the front filter peaks, so both paths line up
  // The ambient filters are the direct filters turned down by 0.2 dB plus a room tail.
  // Splitting them lets distance turn the direct sound down faster than the room.
  static constexpr float kAmbientDirectGain = 0.977243f;
  // Brings a sound in front to the same loudness through the head filters as on the dry
  // path (K-weighted pink noise).
  static constexpr float kBinauralGain = 1.059254f;   // +0.5 dB

  Engine();

  // Each argument holds 16 channels one after another, in ACN order. Not for the audio thread.
  void setFilters(const float* directLeft, const float* directRight,
                  const float* ambientLeft, const float* ambientRight);

  void setSource(int index, int channels, const SourceParams& params);
  void removeSource(int index);
  float* input(int index, int channel) { return sources_[index].in[channel]; }

  // A sound with a path follows it instead of its azimuth, elevation and distance.
  // Times must rise. A count of 0 removes the path.
  void setPath(int index, const PathPoint* points, int count);

  // Where in the song the next block starts, which is where paths are read.
  void setTime(double seconds) { time_ = seconds; }

  void setLayout(Layout layout) { layout_ = layout; }

  // Short filters leave out the room, for devices that cannot keep up with it.
  void setShortFilters(bool on) { shortFilters_ = on; }

  // Clears all tails. The next block starts exactly at the current settings, without gliding.
  void reset();

  void process(float* left, float* right);

 private:
  // Channels of the sound itself, then two decorrelated copies used to widen a mono sound.
  static constexpr int kVoices = 4;

  struct Gains {
    float direct[kVoices][kField];
    float room[kVoices][kField];
    float dry[2][2];          // [channel][ear]
    float reflection;
  };

  struct Source {
    bool active = false;
    bool fresh = true;        // no earlier block to glide from
    int channels = 1;
    SourceParams params;
    float pos[3] = {1, 0, 0};
    float mix[4] = {0, 1, 0, 0};
    float air[2] = {0, 0};
    Gains now = {};
    Allpass decor[2][3];
    DelayLine<2048> reflections;
    int reflectionDelay = 0;
    float in[2][kBlock] = {};
    PathPoint path[kMaxPathPoints];
    int pathCount = 0;
  };

  void clear(Source& source);
  void render(Source& source);
  static void addField(const float* signal, float now[kField], const float target[kField],
                       float bus[kField][kBlock]);
  static void addGlide(const float* signal, float& now, float target, float* out);
  static bool convolve(FieldConvolver& filter, RealFft& fft, const float bus[kField][kBlock], int& quiet);

  RealFft fft_;
  FieldConvolver direct_{kDirectTaps};
  FieldConvolver room_{kAmbientTaps};
  Limiter limiter_;
  SpeakerPanner panner_;
  Layout layout_ = Layout::Free;
  double time_ = 0;
  std::array<Source, kMaxSources> sources_;
  float directBus_[kField][kBlock] = {};
  float roomBus_[kField][kBlock] = {};
  float dryBus_[2][kBlock] = {};
  DelayLine<256> dryDelay_[2];
  float reflectionGains_[2][kField] = {};
  bool shortFilters_ = false;
  bool resetPending_ = true;
  int quietDirect_ = 0, quietRoom_ = 0;
};
