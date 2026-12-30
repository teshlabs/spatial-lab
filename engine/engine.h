#pragma once
#include <array>
#include "core/lanes.h"
#include "core/allpass.h"
#include "core/delay.h"
#include "core/fft.h"
#include "core/limiter.h"
#include "core/pool.h"
#include "core/split.h"
#include "effects/harmattan/harmattan.h"
#include "effects/harmattan/reflections.h"
#include "effects/chain.h"
#include "effects/delay/eko.h"
#include "effects/eq/eq.h"
#include "effects/lastbus/lastbus.h"
#include "effects/giveway/give_way.h"
#include "effects/mainland/third_mainland.h"
#include "effects/meters/loudness.h"
#include "effects/meters/true_peak.h"
#include "effects/reverb/room_reverb.h"
#include "space/body.h"
#include "space/listener.h"
#include "space/speaker_out.h"
#include "space/convolver.h"
#include "space/encode.h"
#include <memory>
#include "space/diffuse_tail.h"
#include "space/environment.h"
#include "space/head.h"
#include "space/late_room.h"
#include "space/layout.h"
#include "space/speakers.h"
#include "space/path.h"
#include "effects/keke/keke.h"
#include "effects/owambe/owambe.h"
#include "space/voices.h"

// Dry goes straight to the ears. The others go through the head, with a little of the room
// (Near), the room as measured (Room), or more of it and duller direct sound (Far).
enum class Mode { Dry, Near, Room, Far };

// Heads: every sound goes through the head's own filters for where it is. Field: the earlier
// renderer, which mixes everything into the field first. It is kept to be compared with.
enum class Renderer { Heads, Field };

struct SourceParams {
  float azimuth = 0;     // radians, positive is left
  float elevation = 0;   // radians, positive is up
  float distance = 1;    // metres
  float width = 0;       // radians between the two sides; above 0 it also widens a mono sound
  float gain = 1;        // fader, mute and solo already applied
  Mode mode = Mode::Near;
  bool lockLevel = false;
  float room = 1;        // multiplies the mode's share of the room
};

// The whole mix. The direct sound of each object goes through its own pair of head filters, or
// straight to the ears when dry; reflections, echoes and reverb go into one shared 16-channel
// field that is filtered to two ears once. process() never allocates.
//
// The host fills input(i, ch) for each sound, then calls process().
class Engine {
 public:
  // 128 sounds and the stereo mix they are compared with.
  static constexpr int kMaxSources = 129;
  // Harmattan can run three times: as two returns, and as one sound's own.
  static constexpr int kSpaces = 3;
  static constexpr int kOwnSpace = 2;
  // Levels reported: one for each sound, then what the reverb and each Harmattan give back.
  static constexpr int kLevels = kMaxSources + 1 + kSpaces;
  static constexpr int kDirectTaps = 256;
  static constexpr int kMaxPathPoints = 256;
  static constexpr int kMaxDelays = 8;       // sounds that can have Eko at once
  static constexpr int kMaxFans = 8;         // sounds that can have Owambe at once
  static constexpr int kMaxTrios = 8;        // and Keke
  static constexpr int kMaxSlows = 4;        // and Go Slow, which keeps seconds of them
  static constexpr int kMaxTunes = 8;        // and Oriki
  static constexpr int kAmbientTaps = 8192;
  // The shorter room tail a device that cannot keep up is given.
  static constexpr int kShortTail = 4096;
  // Where the front filters peak, so that the dry path lines up with the filtered one.
  static constexpr int kDryDelay = 8;
  static constexpr int kFieldDryDelay = 104;
  // The room tail holds no sound for this long, which is dropped to start it with the head filters.
  static constexpr int kTailLead = kFieldDryDelay - kDryDelay;
  static constexpr int kFieldHeadTaps = 256;
  // The ambient filters are the direct filters turned down by 0.2 dB plus a room tail.
  // Splitting them lets distance turn the direct sound down faster than the room.
  static constexpr float kAmbientDirectGain = 0.977243f;
  // Brings a sound in front to the same loudness through the field's filters as on the dry
  // path (K-weighted pink noise).
  static constexpr float kBinauralGain = 1.059254f;   // +0.5 dB
  // The room a sound gets in Near and Far, against Room. Far also loses treble from its direct
  // sound as if it were twice as distant.
  static constexpr float kNearRoom = 0.4f;
  static constexpr float kFarRoom = 1.584893f;   // +4 dB
  // A mono sound is fully widened from this width up.
  static constexpr float kFullWidth = 0.174533f;   // 10 degrees

  Engine();

  // The room filter of one field channel and ear as the head renderer uses it: the tail alone,
  // at its level, its silent start dropped. `tail` holds kAmbientTaps - kTailLead values.
  static void roomTail(const float* direct, const float* ambient, float* tail);
  // Fades a room tail out so that it ends after kShortTail taps, and returns that length.
  static int shorten(float* tail);

  // The field's direct and room filters. Each argument holds 16 channels one after another, in
  // ACN order. Not for the audio thread.
  void setFilters(const float* directLeft, const float* directRight,
                  const float* ambientLeft, const float* ambientRight);

  // The head the sounds are heard with, as third_party/sadie holds it: the measured directions,
  // their filters, and the filters from the field made from them ([ear][16 channels][256]). The
  // level is set here so that a sound ahead is as loud as on the dry path. Not for the audio thread.
  void setHead(const float* directions, int count, const int16_t* taps, float scale, const float* field);

  // Switching clears all tails.
  void setRenderer(Renderer renderer);

  // How many points are going through the field because every voice is taken.
  int overflow() const { return mixes_[0].overflow; }

  void setSource(int index, int channels, const SourceParams& params);
  void removeSource(int index);
  float* input(int index, int channel) { return sources_[index].in[channel]; }

  // Sends a sound to chosen speakers in place of where it stands: a level for each channel of
  // the song's layout in file order, or none to place it again. `bass` is what also goes to the
  // low channel. Neither means anything on headphones with no speaker layout.
  void setSends(int index, float bass, const float* levels, int count);

  // The sound's effects. The order of the inserts is the order they run in.
  void setEffects(int index, const FxSlot* slots, int count);

  // A Harmattan return, 0 or 1: its harmattan::kParams numbers and the gain on what is sent
  // to it. A sound's own Harmattan is set with its effects.
  void setSpace(int slot, const float* p, float gain);
  void removeSpace(int slot);
  /** The room loaded into a space: 0 and 1 are the returns, 2 the sound's own. */
  LoadedRoom& room(int space) { return spaces_[size_t(std::max(0, std::min(space, kSpaces - 1)))].room(); }

  // The environment the sounds are in: the distances from the listener to the front, back,
  // left, right, ceiling and floor in metres, then the decay times of the low, middle and high
  // bands in seconds; kEnvironment numbers. With one, the head renderer finds each sound's
  // reflections from where it is and adds the space's own tail, in place of the measured room.
  // Null takes it away.
  // The tenth is the room model: 0 as songs from before the second model have it, 1 the second,
  // modelled; 2 and 3 the second with a measured response (Jack Lyons hall, York Minster); 4
  // its car, 5 its car as real cars measure it. The last six are the finishes of the surfaces
  // (environment::material).
  static constexpr int kEnvironment = 16;
  void setEnvironment(const float* p);
  // A sound's share of the room's first reflections and of its tail, each 1 as the room has it.
  void setRoomParts(int index, float early, float tail);

  // Which speakers of the layout are listened to, a bit for each channel. It acts on what is
  // heard through headphones only, never on a render. With `alone`, the room is left out too,
  // so that only what those speakers are given is heard.
  void listenTo(unsigned channels, bool alone) {
    heard_ = channels;
    heardAlone_ = alone;
  }
  // Which way the head is turned (space/listener.h), for what is heard on headphones. A render
  // is never turned.
  void setListener(float yaw, float pitch, float roll);
  // Starts the integrated loudness and the range afresh.
  void forgetLoudness() { live_.forget(); }

  // The sound as a thing in space, all of it off until asked for. `facing` is where its front
  // points, in radians from the line to the listener, and `opening` the full angle it radiates
  // into at its own level: 2 pi or more is all round. `muffle`, 0 to 1, is something in the way
  // of the direct sound. `doppler` delays it by its distance, so that a sound that moves changes
  // pitch. `nearHead` hears a sound closer than a metre as a head that close would.
  void setBody(int index, float facing, float opening, float muffle, bool doppler, bool nearHead);
  /** Sounds that can have Doppler at once. */
  static constexpr int kDopplers = 32;
  // What the head in use hears of a diffuse field, as the second room model's tails are shaped.
  const rooms::HeadShape& headShape() const { return headShape_; }

  // The reverb all sends feed.
  void setReverb(float seconds, float damping, float predelayMs);

  // What applies to the whole mix: the tone and width controls, then Last Bus Stop. The safety
  // limiter after them holds the same ceiling, which is never above -1 dBTP.
  struct Master {
    LastBusStop::Settings limit;
    float width = 1, lowsDb = 0, airDb = 0;
  };
  void setMaster(const Master& master);

  // The master screen's readings: the gain reduction since the last call in dB, how much of the
  // two ears is the same (0 to 1, or -1 in silence), then the energy that came from each
  // direction, kSectors of them counted anticlockwise from straight ahead.
  static constexpr int kSectors = 36;
  // Then short-term and integrated loudness in LUFS and the loudness range in LU, then the RMS
  // level of what each speaker of the layout was given, in dBFS.
  static constexpr int kLoudness = 2 + kSectors;
  static constexpr int kSpeakerLevels = kLoudness + 3;
  // Then, for each sound, the level it gains or loses when its speakers are folded to stereo, in
  // dB; 0 where it is not heard from speakers.
  static constexpr int kFold = kSpeakerLevels + SpeakerPanner::kChannels;
  static constexpr int kReadings = kFold + kMaxSources;
  void takeReadings(float* out);

  // Give Way listens to its lead ahead of the song. While keyAhead() of a sound is not negative,
  // the host fills key() with the sound's audio that many samples ahead of the block about to be
  // processed, as input() holds it. For what a render or a jump skips, it fills and pushes the
  // blocks before that one by one.
  float* key(int index, int channel) { return sources_[index].key[channel]; }
  int keyAhead(int index) const { return keyBlocks_[index] < 0 ? -1 : keyBlocks_[index] * kBlock; }
  void pushKey(int index);

  // Samples by which the sound's effects make it late. The host feeds that sound this far ahead
  // of the song time it sets, so that all sounds are heard together.
  int lead(int index) const {
    return sources_[index].active ? sources_[index].effects.latency(factor_) : 0;
  }

  // Runs the sound's inserts over the first `count` samples of input(), at most a block, in
  // place. A host uses it for what a sound that has just begun to be read ahead would otherwise
  // have missed, and drops the result; freezing a sound keeps it.
  void runInserts(int index, int count);

  // The song time, in samples, of the next sample to be fed to a sound, for the effects that keep
  // step with the song. Without it the time runs on from where it was.
  void setFeedTime(int index, double time) { sources_[index].time = time; }

  // Contour's screen: which band is being listened to on a sound, which sound is drawn, and
  // the last Tap::kSize samples that went into and came out of its Contour, followed by how far
  // each band's gain has moved.
  static constexpr int kTapValues = 2 * contour::Tap::kSize + contour::kBands;
  void listen(int index, int band) { sources_[index].effects.listen(band); }
  void setTap(int index) {
    if (index != tapped_) tap_.clear();
    tapped_ = index;
  }
  // What the meter on a sound's plugin face reads.
  // For Eko: how many echoes go through the field for want of a voice, and whether the delay
  // memory is used up. For Give Way: how far the sound has given way, 0 to 1. For Third Mainland:
  // the most the group, then this sound, has been turned down since last asked, in dB.
  void readMeter(int index, int type, float* out);

  void readTap(float* out) const {
    tap_.read(out);
    float* moves = out + 2 * contour::Tap::kSize;
    if (tapped_ >= 0 && tapped_ < kMaxSources) sources_[tapped_].effects.contour().moves(moves);
    else std::fill_n(moves, contour::kBands, 0.f);
  }

  // Export runs the saturator at 4 times the sample rate instead of 2.
  void setHighQuality(bool on) { factor_ = on ? 4 : 2; }

  // Samples by which the output trails the song time.
  // A feed for loudspeakers skips both limiters, and so is not late.
  static constexpr int latency() { return LastBusStop::kLatency + Limiter::kLatency; }

  // What an export for loudspeakers takes in place of the two ears. Speakers gives a 4+7+0 mix
  // from feed(). Objects leaves each placed sound out of it, to be taken by itself with where it
  // is. The room made for headphones and the two ears' master stage are in neither.
  // Check is the 5.1 version a delivery is measured on.
  enum class Feed { None, Speakers, Objects, Check };
  void setFeed(Feed feed) {
    const bool turned = (feed_ == Feed::None) != (feed == Feed::None);
    feed_ = feed;
    live_speakers_ = false;
    if (turned && environment_ && second()) designRoom();
    std::fill(bedded_, bedded_ + kMaxSources, false);
    for (auto& s : sources_) s.objectLevel[0] = s.objectLevel[1] = 0;
  }
  const float* feed(int channel) const { return feedOut_[channel]; }
  // The speaker feed, played to real loudspeakers as the song is heard: feed() then carries each
  // speaker's own delay, level and tone, the channels not listened to are silent, and process()
  // gives a stereo fold of it for the meters. Sounds are still shared between the threads.
  void setLiveSpeakers(bool on) {
    setFeed(on ? Feed::Speakers : Feed::None);
    live_speakers_ = on;
  }
  bool liveSpeakers() const { return live_speakers_; }
  void setSpeakerTrim(int channel, const SpeakerOut::Trim& trim) { out_.set(channel, trim); }
  // One speaker by itself as pink noise, or -1 for the song.
  void checkSpeaker(int channel) { out_.check(channel); }
  // Keeps a sound in the bed of an Objects feed, for a song with more sounds than a file takes
  // objects. Holds until the feed is next set.
  void setBedded(int index) { bedded_[index] = true; }
  const float* object(int index, int channel) const { return objectOut_[index][channel]; }
  // Azimuth and elevation in degrees, as of the last block.
  // Azimuth and elevation in degrees; then 1 if the object was placed in the room, and where:
  // ADM's X (right), Y (front) and Z (up).
  const float* objectPlace(int index, int channel) const { return objectAt_[index][channel]; }

  // Of the output: loudness over the last 400 ms, and the highest true peak since last asked.
  // Each sound's highest sample since last asked, after its inserts and level and before it is
  // placed, so that it says what is playing and not how far away; then the highest of the
  // reverb's output. Writes kLevels values.
  void takeLevels(float* out) {
    for (int i = 0; i < kLevels; ++i) {
      out[i] = levels_[i];
      levels_[i] = 0;
    }
  }
  float momentaryLufs() const { return float(live_.momentary()); }
  float takeTruePeak() { return std::max(peakLeft_.take(), peakRight_.take()); }

  // A sound with a path follows it instead of its azimuth, elevation and distance.
  // Times must rise. A count of 0 removes the path.
  void setPath(int index, const PathPoint* points, int count, bool through = false);
  // Standard mode for a sound that has been set: the speakers take it by its place in a room
  // box whose walls are a metre away (allocentric::fromMetres), at a level that does not change
  // with distance, with a size 0 to 1, snapped to a speaker within `snap` (below 0, never) and
  // only into the speakers `zones` allows (SpeakerPanner::Zones). `on` false puts it back.
  void setBox(int index, bool on, float size, float snap, int zones);

  // Where in the song the next block starts, which is where paths are read.
  void setTime(double seconds) { time_ = seconds; }

  void setLayout(Layout layout) { layout_ = layout; }

  // Short filters leave out the room, for devices that cannot keep up with it.
  void setShortFilters(bool on) { shortFilters_ = on; }

  // What playback gives up on a device that cannot keep up: the second half of each head
  // filter, then most of the room's tail. Export never does.
  // Lends the engine threads to share the sounds between; see core/lanes.h. Not while processing.
  void setHelpers(const Helpers& helpers) { helpers_ = helpers; }
  void setHeadTaps(int taps) { voices_.setParts(taps / kBlock); }
  void setShortTail(bool on) { shortTail_ = on; }

  // With the late room elsewhere, the engine convolves only the start of the tail. The host
  // then passes roomBus() of each block on, and fills late(ear) before the block in which that
  // part of the tail is due. Only the head renderer does this.
  void setLate(bool on) { late_ = on; }
  const float* roomBus() const { return &mixes_[0].roomBus[0][0]; }
  float* late(int ear) { return lateIn_[ear]; }

  // Clears all tails. The next block starts exactly at the current settings, without gliding.
  void reset();

  void process(float* left, float* right);

 private:
  // Channels of the sound itself, then two decorrelated copies used to widen a mono sound.
  static constexpr int kPoints = 4;

  struct Gains {
    float direct[kPoints][kField];   // into the field
    float room[kPoints][kField];
    float head[kPoints];             // into the point's own voice
    float seen[kPoints];             // how loud the point is at the head, for the energy map
    float speaker[kPoints][SpeakerPanner::kSpeakers];   // into the virtual speakers' voices
    float dry[2][2];                 // [channel][ear]
    float reflection;
  };

  // Where one of a sound's points is heard from.
  struct Point {
    int voice = -1;           // its voice in the pool, or -1
    bool field = false;       // the pool was full, so it goes through the field
    int quiet = 0;            // blocks of silence fed to the voice since it last sounded
    int direction = 0;
    float azimuth = 1e9f, elevation = 0;   // what `direction` was found for
    unsigned turn = 0;                     // and which turn of the head
  };

  struct Source {
    bool active = false;
    bool fresh = true;        // no earlier block to glide from
    float objectLevel[2] = {};
    int channels = 1;
    float toSpeakers[SpeakerPanner::kChannels] = {};
    int sendCount = 0;        // above 0, the sound is sent to speakers and not placed
    float bass = 0, bassNow = 0;
    bool lowOnly = false;
    SourceParams params;
    float pos[3] = {1, 0, 0};
    // Standard mode: the speakers take the sound by its place in a room box.
    bool boxed = false;
    float earlyShare = 1, tailShare = 1;
    float size = 0, snap = -1;
    int zones = 0;
    // The last gains worked out for each point of a sound with a size, which costs enough to keep.
    struct Sized {
      float place[3] = {9, 9, 9}, size = -1, snap = -1;
      int zones = -1, layout = -1;
      float share[SpeakerPanner::kSpeakers] = {};
    } sized[kPoints];
    float mix[4] = {0, 1, 0, 0};   // how much of each mode is in force
    float wide = 0;                // how far a mono sound is widened
    float tailSend = 0;            // the level its environment's tail last heard it at
    float air[2] = {0, 0};
    float farAir[kPoints] = {};
    Gains now = {};
    Point points[kPoints];
    float facing = 0, opening = 7, muffle = 0;
    bool nearHead = false;
    float radiated = 1;             // what the room hears of a directional sound
    float bodyNow = 1;              // the level the facing and muffling left it at
    float bodyLow[kPoints] = {};
    int doppler = -1;               // its delay, or -1
    float delayNow = -1;            // in samples; below 0 before the first block
    // Close to the head: what both ears share is filtered into the point's voice, and their
    // difference into a second voice heard the other way up in the right ear.
    float near[kPoints][4] = {{1, 1, 0, 0}, {1, 1, 0, 0}, {1, 1, 0, 0}, {1, 1, 0, 0}};
    float nearLow[kPoints] = {};
    Point side[kPoints];
    Allpass decor[2][3];
    DelayLine<2048> reflections;
    int reflectionDelay = 0;
    float in[2][kBlock] = {};
    PathPoint path[kMaxPathPoints];
    int pathCount = 0;
    bool pathThrough = false;
    Chain effects;
    int delayUnit = -1;       // which of the delay lines it holds
    int fanUnit = -1;         // which of Owambe's units it holds
    int trioUnit = -1;        // and of Keke's
    int slowUnit = -1;        // and of Go Slow's
    int tuneUnit = -1;        // and of Oriki's
    double time = 0;          // song time of the next sample fed
    float delayIn = 0;
    float echo[eko::kEchoes][kField] = {};
    float send = 0;
    float spaceSend = 0;
    int spaceSlot = -1;       // the Harmattan its send last went to
    bool echoing = false;     // whether its line for reflections holds its latest samples
    harmattan::Reflector reflectors[kSpaces];
    Bell dip[2] = {};
    giveway::Follower follower;
    float giveWay[giveway::kParams] = {};   // as last set, to come back by when it is taken off
    float key[2][kBlock] = {};
    float processed[2][kBlock] = {};   // after the inserts
    mainland::Detector detector;       // its own, for Third Mainland turned towards each its own
    float glueOn = 0, glueMix = 1, glueMakeUp = 1;   // where the last block of it ended
    float turnedDown[2] = {};          // by the group's gain and by its own, since last asked
  };

  // Points that a plugin places round a sound, as Owambe and Keke do: where each is heard from
  // and how loud by the end of the block, and the voice that gives it.
  template <int N>
  struct PlaceGains {
    float direct[N][kField];
    float head[N];
    float speaker[N][SpeakerPanner::kSpeakers];
    float seen[N];
    float azimuth[N], elevation[N];
  };
  template <int N>
  struct Placed {
    Point points[N];
    PlaceGains<N> now = {};
  };

  // What Owambe keeps for one sound.
  struct Fan {
    owambe::Splitter split[2];
    owambe::Blur blur[owambe::kBands];
    float set[owambe::kParams] = {};       // as last set, to glide out by when it is taken off
    float width[owambe::kBands] = {};      // radians
    float amount[owambe::kBands] = {};     // of blur, less for a narrow band
    float amountWas[owambe::kBands] = {};  // where the last block of it ended
    float lift = 0, centre = 120;
    bool fresh = true;
    Placed<owambe::kPoints> placed;
    float whole = 0;                       // the level of the sound left in one place,
    float last[2][kBlock] = {};            // and the sound itself one block ago, for the meter
    owambe::Fold fold;

    void clear() { *this = Fan(); }
  };

  // And Keke.
  struct Trio {
    keke::Keke dsp;
    float set[keke::kParams] = {};
    Placed<keke::kVoices> placed;
    float ears[keke::kVoices][2] = {};     // of a Dry sound

    void clear() { *this = Trio(); }
  };

  template <int N>
  void aimPoint(const Source& s, const Placed<N>& placed, PlaceGains<N>& to, int i, float azimuth, float elevation, float gain);
  // The speakers' shares and the field gains of something a sound puts in this direction, by the
  // sound's own way of placing.
  bool inBox(const Source& s) const { return s.boxed && placedIn() != Layout::Free; }
  void shares(const Source& s, float azimuth, float elevation, float out[SpeakerPanner::kSpeakers]) const;
  void encodeFor(const Source& s, float azimuth, float elevation, float out[kField]) const;
  void roomShares(Source& s, int point, const float place[3], float out[SpeakerPanner::kSpeakers]);
  template <int N>
  bool claim(Placed<N>& placed, const PlaceGains<N>& to);
  template <int N>
  void soundPoint(Placed<N>& placed, int i, const float* signal, const PlaceGains<N>& to);
  template <int N>
  void releasePoints(Placed<N>& placed);
  // Whether every point has handed its voice back.
  template <int N>
  static bool quiet(const Placed<N>& placed);
  void clear(Source& source);
  void tune(Fan& fan, const FxSlot* slot);
  void renderFan(Source& source, Fan& fan, const float direct[][kBlock], const PlaceGains<owambe::kPoints>& to,
                 float whole, float azimuth);
  void releaseFan(Source& source);
  void releaseTrio(Source& source);
  void release(Source& source);
  bool heads() const { return renderer_ == Renderer::Heads && head_.loaded(); }
  void renderSpeakers();
  int frontPair(int side) const;
  void renderVoice(Point& point, const float* signal, float now, float target, float azimuth, float elevation,
                   float right = 1);
  static void take(const Source& source, float in[2][kBlock], int count);
  void sends(Source& source, const float signal[][kBlock], float azimuth, float elevation, float distance,
             float fader, float startFader);
  void echoes(Source& source, const FxSlot& delay, const float* mono, float azimuth, float elevation,
              float distance, float fader, float startFader);
  void releaseEchoes(int unit);
  void placeWalls();
  bool inEnvironment() const { return environment_ && heads(); }
  void aimEnvironment();
  void placeEnvironment();
  void runReverb();
  void runTail(float* left, float* right);
  void tailToSpeakers();
  void designRoom();
  void findLeads();
  void runInsertChain(Source& source, int index);
  void hearGroups();
  void glue(Source& source, float in[2][kBlock]);
  // Sends the sound to its Harmattan and adds its reflections in that box.
  void space(Source& source, int index, const float signal[][kBlock], float fader, float level, float startFader);
  void runSpaces();
  void render(Source& source, int index);
  static void addField(const float* signal, float now[kField], const float target[kField],
                       float bus[kField][kBlock]);
  static void addGlide(const float* signal, float& now, float target, float* out);
  static bool convolve(FieldConvolver& filter, RealFft& fft, const float bus[kField][kBlock], int& quiet);

  // Everything the sounds add into as they are placed. Each lane has its own.
  struct Mix {
    float directBus[kField][kBlock] = {};
    float roomBus[kField][kBlock] = {};
    float dryBus[2][kBlock] = {};
    float reverbBus[kBlock] = {};
    float wallBus[2][kBlock] = {};   // what each wall reflects this block
    bool walls = false;
    float bassBus[kBlock] = {};
    bool bassFed = false;
    float speakerBus[SpeakerPanner::kSpeakers][kBlock] = {};
    bool speakerFed[SpeakerPanner::kSpeakers] = {};
    float earlyBus[2 * environment::kDirections][kBlock] = {};
    bool earlyUsed[2 * environment::kDirections] = {};
    float tailIn[kBlock] = {};
    float spaceBus[kSpaces][kBlock] = {};
    float echoBus[kSpaces][harmattan::kDirections][kBlock] = {};
    int overflow = 0;
    float sectors[kSectors] = {};
  };
  Mix& mix() { return mixes_[tlsLane]; }
  // Adds what lanes 1 and up made into lane 0's buses.
  void sumLanes(int lanes);
  void clearMix(Mix& mix);
  void shareOut(void (Engine::*stage)(int));
  void insertLane(int lane);
  void renderLane(int lane);
  // A sound that writes where others do is left for the audio thread.
  bool alone(const Source& source) const;
  Helpers helpers_;
  int lanes_ = 1;
  std::array<Mix, kLanes> mixes_;

  RealFft fft_;
  FieldConvolver direct_{kDirectTaps};
  FieldConvolver room_{kAmbientTaps};
  Head head_;
  const body::NearHead nearHead_;
  struct Doppler {
    DelayLine<2048> line[2];
    bool used = false;
  };
  std::array<Doppler, kDopplers> dopplers_;
  VoicePool voices_;
  Renderer renderer_ = Renderer::Heads;
  // A speaker layout heard through the head: what each speaker plays this block.
  // The layout sounds are placed in: an export for speakers has its own.
  // A file for speakers takes the song's layout, 7.1.4 if the song is for headphones; an object
  // file's bed is 7.1.4.
  Layout placedIn() const {
    if (feed_ == Feed::None) return layout_;
    if (feed_ == Feed::Objects) return Layout::Immersive712;  // an ADM bed
    if (feed_ == Feed::Check) return Layout::Surround51;
    return layout_ == Layout::Free ? Layout::Immersive714 : layout_;
  }
  // Whether placed sounds are shared between speakers: a feed needs no head for that.
  bool bySpeakers() const { return feed_ != Feed::None || (heads() && layout_ != Layout::Free); }
  void mixFeed();
  // How much of each channel of a sent sound each speaker of the layout in use plays.
  void sendTo(const Source& s, int channel, float gain, float out[SpeakerPanner::kSpeakers]) const;
  // Takes the low channel's signal below 120 Hz. False while it is silent.
  bool filterBass();
  Feed feed_ = Feed::None;
  bool live_speakers_ = false;
  SpeakerOut out_;
  void playSpeakers(float* left, float* right);
  bool bedded_[kMaxSources] = {};
  float feedOut_[speakers::kChannels][kBlock] = {};
  float objectOut_[kMaxSources][2][kBlock] = {};
  float objectAt_[kMaxSources][2][6] = {};
  int speakerQuiet_[SpeakerPanner::kSpeakers] = {};
  int speakerDirection_[SpeakerPanner::kSpeakers] = {};
  // Lows, Air and Width, eased towards their settings a block at a time.
  void tone(float* left, float* right);
  void heard(float azimuth, float energy);

  LastBusStop bus_;
  Limiter limiter_;
  Shelf lows_[2], air_[2];
  float lowsDb_ = 0, lowsNow_ = 0, airDb_ = 0, airNow_ = 0, width_ = 1, widthNow_ = 1;
  bool toneRuns_ = false;
  int heardBlocks_ = 0;
  double ears_[3] = {};                                     // left x right, left, right
  SpeakerPanner panner_;
  Split bassSplit_;
  Section bassSections_[2];
  float bass_[kBlock] = {};
  int bassQuiet_ = 64;   // blocks since the low channel was last fed, up to 64
  speakers::Decoder decoder_{panner_, Layout::Immersive714};
  contour::Tap tap_;
  int tapped_ = -1;
  Layout layout_ = Layout::Free;
  double time_ = 0;
  std::array<Source, kMaxSources> sources_;
  float levels_[kLevels] = {};
  float lateIn_[2][kBlock] = {};
  bool late_ = false;
  bool shortTail_ = false;
  DelayLine<256> dryDelay_[2];
  float reflectionGains_[2][kField] = {};
  bool environment_ = false;
  environment::Space space_;
  float given_[kEnvironment] = {};
  environment::Late tail_;
  std::unique_ptr<rooms::Tail> diffuse_;   // the second model's tail
  rooms::HeadShape headShape_;
  float decay_[rooms::kBands] = {};
  bool second() const { return given_[9] >= 1.f; }
  // A measured room and the car give every sound the same response, without reflections of its own.
  bool fixedResponse() const { return given_[9] >= 2.f; }
  float fieldFirst_[2 * 4 * 256] = {};   // the head's filters for the first four channels
  // The second model's level for reflections of a sound this far off, and for its tail.
  float earlyTarget(float distance) const;
  float tailShareAt(float distance) const;
  std::vector<environment::Early> early_;   // one for each sound
  float dull_[2 * environment::kDirections] = {};   // what a surface keeps of the treble, filtering
  int earlyQuiet_[environment::kDirections] = {};
  int earlyDirection_[environment::kDirections] = {};
  bool shortFilters_ = false;
  bool resetPending_ = true;
  int quietDirect_ = 0, quietRoom_ = 0;

  const ChainTables tables_;
  int factor_ = 2;
  eko::Memory echoMemory_;
  Pool<eko::Eko, kMaxDelays> delays_;
  Pool<Fan, kMaxFans> fans_;
  Pool<Trio, kMaxTrios> trios_;
  Pool<goslow::Memory, kMaxSlows> slows_;
  Pool<oriki::Oriki, kMaxTunes> tunes_;
  // Where each echo is heard from, and the level going into its voice.
  struct EchoPoint {
    Point point;
    float head = 0;
    float air = 0;
  };
  EchoPoint echoPoints_[kMaxDelays][eko::kEchoes];
  RoomReverb reverb_;
  std::array<harmattan::Harmattan, kSpaces> spaces_;
  std::array<DelayLine<harmattan::kEchoSize>, kMaxSources> echoLines_;
  bool spaceOn_[kSpaces] = {};
  int ownSpace_ = -1;       // the sound whose own Harmattan is in the third
  float spaceGain_[kSpaces] = {0, 0, 1}, spaceGainNow_[kSpaces] = {0, 0, 1};
  float echoTone_[kSpaces][harmattan::kDirections] = {};
  float echoGains_[harmattan::kDirections][kField] = {};
  DelayLine<8192> predelay_;
  int predelaySamples_ = 480;
  float reverbSeconds_ = 1.6f;
  float reverbField_[RoomReverb::kLines][kField] = {};
  int quietReverb_ = 1 << 30;

  // One detector for each group that has Third Mainland, and what it says this block.
  mainland::Detector groups_[kMaxSources];
  float groupReduction_[kMaxSources][kBlock] = {};
  giveway::Key keys_[kMaxSources];
  int keyBlocks_[kMaxSources];   // how far ahead each sound is listened to, or -1
  LoudnessMeter live_{true};
  unsigned heard_ = ~0u;
  Listener listener_;
  unsigned turns_ = 0;
  float yawNow_ = 0;        // the yaw the field was last turned by
  // The head filter for a direction in the room.
  int filterToward(float x, float y, float z) const {
    listener_.seen(x, y, z);
    return head_.nearest(x, y, z);
  }
  void aimSpeakers();
  bool heardAlone_ = false;
  float speakerEnergy_[SpeakerPanner::kSpeakers] = {};
  float foldedLevel(const Source& s) const;
  TruePeak peakLeft_, peakRight_;
};
