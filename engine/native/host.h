#pragma once
#include <atomic>
#include <cstdint>
#include <memory>
#include <mutex>
#include <string>
#include <thread>
#include <vector>

// Plays a song natively the way the browser's audio thread does (app/src/audio/worklet.ts):
// the transport, the sounds put together from their stored recordings, the engine, the meters.
// It knows nothing of Android, so it is built and tested with the engine.
//
// send() and the reading side are for one control thread; render() is for the audio thread,
// which takes no lock, reads no file and allocates only when handed a new head, filters or
// room, as the browser's does.
namespace native {

constexpr int kBlock = 128;
// A quarter of a second, four of them held: a second of each sound, which for 128 stereo sounds is
// 49 MB. The browser holds two-second pieces (app/src/audio/chunks.ts); what they add up to is the
// same samples.
constexpr int kChunk = 12000;
constexpr int kSlots = 4;
constexpr int kSources = 129;   // as Engine::kMaxSources
constexpr int kLevels = kSources + 4;
constexpr int kReadings = 194;
constexpr int kSpectrum = 8192;
constexpr int kOutputs = 24;    // as SpeakerPanner::kChannels

struct Report {
  double frame = 0;
  bool playing = false, waiting = false;
  int stalls = 0, overflow = 0;
  float lufs = -200, truePeak = 0;
  float ears[2] = {0, 0};   // the highest sample of each since the last report
  float levels[kLevels] = {};
  float readings[kReadings] = {};
  float load = 0, slow = 0;   // the mean and the slowest block of the last ten seconds, in ms
  int windows = 0;            // how many such windows have closed
};

class Host {
 public:
  // `audio` is the folder of the page's recordings, one file of interleaved floats each, and
  // `imported` that of the files the app imported itself (stored.h).
  explicit Host(std::string audio, std::string imported = "");
  ~Host();
  Host(const Host&) = delete;

  // Records as protocol.h lays them out, several at once.
  void send(const uint8_t* data, size_t size);
  // The latest meters and place in the song. Peaks start again after each call.
  Report report();
  // The last kSpectrum samples of the two ears' sum, oldest first.
  void recent(float* out) const;
  // Fills the buffer of a plugin's face asked for with kDraw; false until it has been read.
  bool drawn(std::vector<float>& out, int& index, int& type);

  void render(float* left, float* right, int frames);
  // The same for a device with more than two channels: the speaker feed once asked for, or the
  // two ears in the first two.
  void render(float* const* out, int channels, int frames);

  // For mixing ahead of the device (ahead.h), all from the thread that renders but changes().
  // How much of what has been rendered is still to be heard, so that a pause stops where it sounds.
  void behind(int frames);
  // True once after a render that moved the transport.
  bool jumped();
  // Counts the settings given to the engine since the start.
  unsigned changes() const;
  // The place in the song the next block begins at.
  double at() const;
  // For renders without a device: waits until the pieces needed next have been read.
  void waitForAudio();
  // Makes this host a render: at high quality, running on past the song's end so that tails ring
  // out, and reading the song itself. Call before send().
  void offline();
  // Whether the song asked for its renders to be dithered to 24 bits.
  bool dithered() const;
  // For a render for speakers or of objects, from the thread that renders. `which` is
  // Engine::Feed; the sounds in `bedded` are mixed into the bed. After each block of kBlock
  // frames render() has made: the feed's channels, each object by itself and where it is, and the
  // 5.1 version for the meter.
  void feed(int which, const std::vector<int>& bedded);
  const float* fed(int channel) const;
  const float* object(int source, int channel) const;
  const float* objectPlace(int source, int channel) const;
  // Frames the output runs behind, from the limiter looking ahead.
  int latency() const;
  // The bytes of audio held for the song last sent. For the control thread.
  size_t audioBytes() const;

 private:
  struct Impl;
  std::unique_ptr<Impl> impl_;
};

}  // namespace native
