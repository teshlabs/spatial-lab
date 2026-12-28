#include "host.h"
#include <algorithm>
#include <chrono>
#include <cmath>
#include <cstdio>
#include <map>
#include "../wasm/api.cpp"
#include "monitor.h"
#include "protocol.h"
#include "stored.h"
#include "workers.h"

namespace native {
static_assert(kSources == Engine::kMaxSources && kLevels == Engine::kLevels && kReadings == Engine::kReadings, "host.h has these by itself");
namespace {

constexpr double kRate = 48000;
constexpr double kFadeStep = double(kBlock) / 480;   // 10 ms in and out, so that play and pause never click
constexpr int kSeam = 96;                            // 2 ms down and up where a loop joins
constexpr int kFxFloats = 2 + kFxParams;
constexpr int kContourValues = 2 * 4096 + 16;

struct Clip {
  std::string audio;
  double start, offset, length, gain, fadeIn, fadeOut;
};

struct Track {
  int channels = 1;
  std::vector<Clip> clips;
};

// One stored piece: `want` is set by the audio thread and `have` by the reader, which leaves a
// buffer alone once the two agree until `want` moves on.
struct Slot {
  std::atomic<int> want{-1}, have{-1};
  std::vector<std::vector<float>> data;   // for each track, its channels one after the other
};

struct Song {
  std::vector<Track> tracks;
  int length = 0;
  Slot slots[kSlots];
};

struct Event {
  double frame;
  uint32_t op;
  std::vector<uint8_t> payload;
};

// The timed calls that lanes, movements and cables come to, one list for each thing they set.
struct Lane {
  uint32_t op;
  int index;
  std::vector<Event> events;
  int applied = -1;
};

struct Command {
  uint32_t op = 0;
  std::vector<uint8_t> payload;
  std::unique_ptr<Song> song;
  std::unique_ptr<std::vector<Lane>> lanes;
  std::unique_ptr<monitor::Hearing> hearing;
};

template <typename T, int N>
class Ring {
 public:
  bool push(T v) {
    const int at = head_.load(std::memory_order_relaxed), next = (at + 1) % N;
    if (next == tail_.load(std::memory_order_acquire)) return false;
    items_[at] = v;
    head_.store(next, std::memory_order_release);
    return true;
  }
  bool full() const { return (head_.load() + 1) % N == tail_.load(); }
  bool half() const { return (head_.load() + N - tail_.load()) % N >= N / 2; }
  T pop() {
    const int at = tail_.load(std::memory_order_relaxed);
    if (at == head_.load(std::memory_order_acquire)) return T{};
    T v = items_[at];
    tail_.store((at + 1) % N, std::memory_order_release);
    return v;
  }

 private:
  T items_[N] = {};
  std::atomic<int> head_{0}, tail_{0};
};

// The level of a clip's fades `frame` frames into it, as app/src/audio/compose.ts has it.
double fadeAt(const Clip& c, double frame) {
  const auto rise = [](double x) { const double s = std::sin(x * 1.5707963267948966); return s * s; };
  double level = 1;
  if (frame < c.fadeIn) level *= rise((frame + 0.5) / c.fadeIn);
  const double left = c.length - 1 - frame;
  if (left < c.fadeOut) level *= rise((left + 0.5) / c.fadeOut);
  return level;
}

}  // namespace

struct Host::Impl {
  Impl(std::string folder, std::string other) : audio(std::move(folder)), imported(std::move(other)) {
    sl_create();
    own = engine;
    own->setHelpers(workers.helpers());
    reader = std::thread([this] { read(); });
  }

  ~Impl() {
    quit = true;
    reader.join();
    while (Command* c = incoming.pop()) delete c;
    collect();
    delete song;
    delete lanes;
    for (Command* c : rooms) delete c;
    delete hearing;
    delete own;
    engine = nullptr;
  }

  // ---- the control thread ----

  const std::string audio, imported;
  // This host's engine, taken up by whichever thread is about to use it.
  Engine* own = nullptr;
  // A render: the song is not left at its end, and nothing waits for a device.
  bool offline = false;
  size_t audioBytes = 0;
  Ring<Command*, 8192> incoming;
  Ring<Command*, 8192> spent;
  Ring<Song*, 64> oldSongs;
  Ring<std::vector<Lane>*, 64> oldLanes;
  Ring<monitor::Hearing*, 64> oldHearings;
  std::mutex readerLock;
  // Held by whichever thread is at the engine: the audio thread for each block, and the control
  // thread when it has to empty the queue because no audio thread is doing so.
  std::atomic_flag atWork = ATOMIC_FLAG_INIT;
  std::atomic<Song*> published{nullptr};
  std::atomic<bool> quit{false};
  // The engine shares each block's sounds with these.
  Workers workers{Workers::spare()};
  std::thread reader;

  void collect() {
    while (Command* c = spent.pop()) delete c;
    while (auto* l = oldLanes.pop()) delete l;
    while (auto* h = oldHearings.pop()) delete h;
    // The reader may still be filling one that has just been replaced.
    while (Song* s = oldSongs.pop()) {
      std::lock_guard<std::mutex> lock(readerLock);
      delete s;
    }
  }

  void compose(const Track& track, int index, std::vector<float>& out, std::map<std::string, stored::File>& files) {
    std::fill(out.begin(), out.end(), 0.f);
    const double from = double(index) * kChunk;
    const int channels = track.channels;
    std::vector<float> data;
    std::vector<uint8_t> raw;
    for (const Clip& clip : track.clips) {
      const double begin = std::max(from, clip.start);
      const double end = std::min(from + kChunk, clip.start + clip.length);
      if (end <= begin) continue;
      auto found = files.find(clip.audio);
      if (found == files.end()) found = files.emplace(clip.audio, stored::open(imported, audio, clip.audio)).first;
      const stored::File& recording = found->second;
      if (!recording.file) continue;
      const size_t width = size_t(stored::width(recording.kind));
      const size_t wanted = size_t(end - begin);
      data.resize(wanted * channels);
      raw.resize(wanted * channels * width);
      if (std::fseek(recording.file, long((clip.offset + begin - clip.start) * channels * width), SEEK_SET)) continue;
      const size_t got = std::fread(raw.data(), width * channels, wanted, recording.file);
      stored::get(recording.kind, raw.data(), data.data(), got * channels);
      const double into = begin - clip.start;
      for (size_t i = 0; i < got; ++i) {
        const double gain = clip.gain * fadeAt(clip, into + double(i));
        for (int c = 0; c < channels; ++c) {
          float& to = out[size_t(c) * kChunk + size_t(begin - from) + i];
          to = float(to + gain * data[i * channels + c]);
        }
      }
    }
  }

  void fill(Song& s, Slot& slot, int index, std::map<std::string, stored::File>& files) {
    slot.have.store(-1, std::memory_order_release);
    for (size_t t = 0; t < s.tracks.size(); ++t) compose(s.tracks[t], index, slot.data[t], files);
    slot.have.store(index, std::memory_order_release);
  }

  void read() {
    while (!quit) {
      {
        std::lock_guard<std::mutex> lock(readerLock);
        std::map<std::string, stored::File> files;
        if (Song* s = published.load(std::memory_order_acquire)) {
          for (Slot& slot : s->slots) {
            const int want = slot.want.load(std::memory_order_acquire);
            if (want >= 0 && slot.have.load(std::memory_order_acquire) != want) fill(*s, slot, want, files);
          }
        }
        for (auto& f : files)
          if (f.second.file) std::fclose(f.second.file);
      }
      std::this_thread::sleep_for(std::chrono::milliseconds(3));
    }
  }

  // Reads a song's tracks, with the pieces at `position` already composed, so that it starts
  // at once.
  std::unique_ptr<Song> readSong(wire::Reader r, double position) {
    auto s = std::make_unique<Song>();
    r.i();
    const int count = std::min(r.i(), int32_t(kSources));
    s->length = int(r.d());
    for (int t = 0; t < count; ++t) {
      Track track;
      track.channels = r.i() == 2 ? 2 : 1;
      const int clips = r.i();
      for (int k = 0; k < clips && r.more(); ++k) {
        Clip clip;
        const int n = r.i();
        const char* id = r.span<char>(size_t(std::max(0, n)));
        if (id) clip.audio.assign(id, size_t(n));
        for (double* v : {&clip.start, &clip.offset, &clip.length, &clip.gain, &clip.fadeIn, &clip.fadeOut}) *v = r.d();
        track.clips.push_back(std::move(clip));
      }
      s->tracks.push_back(std::move(track));
    }
    size_t samples = 0;
    for (const Track& t : s->tracks) samples += size_t(t.channels) * kChunk * kSlots;
    audioBytes = samples * sizeof(float);
    std::map<std::string, stored::File> files;
    const int first = int(std::max(0.0, position)) / kChunk;
    for (int k = 0; k < kSlots; ++k) {
      Slot& slot = s->slots[k];
      for (const Track& t : s->tracks) slot.data.emplace_back(size_t(t.channels) * kChunk);
      if (double(first + k) * kChunk >= s->length) continue;
      slot.want = first + k;
      fill(*s, slot, first + k, files);
    }
    for (auto& f : files)
      if (f.second.file) std::fclose(f.second.file);
    return s;
  }

  static std::unique_ptr<std::vector<Lane>> readLanes(wire::Reader r) {
    auto out = std::make_unique<std::vector<Lane>>();
    std::map<std::pair<uint32_t, int>, size_t> at;
    const int count = r.i();
    for (int k = 0; k < count && r.more(); ++k) {
      Event e;
      e.frame = r.d();
      e.op = uint32_t(r.i());
      const int n = r.i();
      const uint8_t* bytes = r.span<uint8_t>(size_t(std::max(0, n)));
      if (!bytes || n < 4) break;
      e.payload.assign(bytes, bytes + n);
      const int index = wire::Reader(bytes, size_t(n)).i();
      auto found = at.find({e.op, index});
      if (found == at.end()) {
        found = at.emplace(std::make_pair(e.op, index), out->size()).first;
        out->push_back({e.op, index, {}, -1});
      }
      (*out)[found->second].events.push_back(std::move(e));
    }
    return out;
  }

  static std::unique_ptr<monitor::Hearing> readHearing(wire::Reader r) {
    auto h = std::make_unique<monitor::Hearing>();
    const auto band = [&r](monitor::Biquad& b) {
      b.b0 = r.f(), b.b1 = r.f(), b.b2 = r.f(), b.a1 = r.f(), b.a2 = r.f();
    };
    h->preamp = r.f();
    h->correction = std::min(r.i(), int32_t(monitor::kMaxBands));
    for (int k = 0; k < h->correction; ++k) band(h->bands[k]);
    h->mono = r.i() != 0;
    h->place = std::min(r.i(), int32_t(monitor::kMaxBands));
    for (int k = 0; k < h->place; ++k) band(h->placeBands[k]);
    const int length = r.i();
    if (length > 0) {
      const float* ir[4];
      bool whole = true;
      for (const float*& channel : ir) whole &= (channel = r.span<float>(size_t(length))) != nullptr;
      if (whole) {
        h->room = std::make_unique<monitor::Room>();
        h->room->set(ir, length);
      }
    }
    h->level = r.f();
    h->start();
    return h;
  }

  void send(const uint8_t* data, size_t size) {
    collect();
    wire::Reader all(data, size);
    while (all.left() >= 8) {
      const uint32_t op = uint32_t(all.i());
      const size_t n = size_t(all.i());
      const uint8_t* bytes = all.span<uint8_t>(n);
      if (!bytes) return;
      auto c = std::make_unique<Command>();
      c->op = op;
      const wire::Reader r(bytes, n);
      if (op == wire::kLoad) {
        c->song = readSong(r, 0);
      } else if (op == wire::kClips) {
        c->song = readSong(r, lastFrame.load());
      } else if (op == wire::kTimeline) {
        c->lanes = readLanes(r);
      } else if (op == wire::kHearing) {
        c->hearing = readHearing(r);
      } else {
        c->payload.assign(bytes, bytes + n);
      }
      // The audio thread empties the queue every block. While the stream is stopped nothing does,
      // and a finger on a slider soon fills it.
      if (incoming.half()) drain();
      for (int tries = 0; incoming.full() && tries < 200; ++tries) std::this_thread::sleep_for(std::chrono::milliseconds(2));
      if (incoming.push(c.get())) c.release();
    }
  }

  void drain() {
    while (atWork.test_and_set(std::memory_order_acquire)) std::this_thread::sleep_for(std::chrono::milliseconds(1));
    engine = own;
    take();
    atWork.clear(std::memory_order_release);
    collect();
  }

  // ---- the audio thread ----

  Song* song = nullptr;
  std::vector<Lane>* lanes = nullptr;
  Command* rooms[3] = {};
  int roomParts[3] = {}, roomNext[3] = {};
  monitor::Hearing* hearing = nullptr;
  Command* once = nullptr;
  size_t onceAt = 0;
  int position = 0, stalls = 0, blocks = 0;
  // Frames rendered and not yet heard, whether the transport has moved, and settings taken.
  int behind = 0;
  bool jumped = false;
  std::atomic<unsigned> changes{0};
  double seekTo = -1;
  bool playing = false, started = false, waiting = false, looping = false, wrapped = false;
  double loopFrom = 0, loopTo = 0;
  float fade = 0;
  int fed[2 * kSources] = {};
  float monitorGain = 1, gainNow = 1;
  bool monitorMono = false;
  float fifo[2][kBlock] = {};
  int fifoAt = kBlock;
  // Above two, the loudspeakers' channels; `fifo` then holds their fold, for the meters.
  int speakers = 0;
  bool dithered = false;
  float fed_out[kOutputs][kBlock] = {};

  // What the control thread reads. The audio thread only ever tries the lock.
  std::mutex reportLock;
  Report shared;
  float peaks[2] = {0, 0};
  std::atomic<double> lastFrame{0};
  float ring[kSpectrum] = {};
  std::atomic<int> ringAt{0};
  std::vector<float> face = std::vector<float>(kContourValues);
  int faceIndex = -1, faceType = 0;
  bool faceFresh = false;

  // The mean and the slowest block of ten seconds.
  double loadSum = 0, loadWorst = 0;
  int loadCount = 0, loadBins[200] = {};
  float load = 0, slow = 0;
  int windows = 0;

  int sources() const { return song ? int(song->tracks.size()) : 0; }

  void engineCall(uint32_t op, wire::Reader r) {
    switch (op) {
      case wire::kFilters: {
        const float* sets[4];
        for (const float*& set : sets) {
          const int n = r.i();
          set = r.span<float>(size_t(std::max(0, n)));
          if (!set) return;
        }
        sl_set_filters(sets[0], sets[1], sets[2], sets[3]);
        break;
      }
      case wire::kHead: {
        const int count = r.i();
        const float scale = r.f();
        const int taps = r.i(), field = r.i();
        const float* directions = r.span<float>(size_t(count) * 3);
        const int16_t* t = r.span<int16_t>(size_t(taps));
        const float* f = r.span<float>(size_t(field));
        if (directions && t && f) sl_set_head(directions, count, t, scale, f);
        break;
      }
      case wire::kSource: {
        const int index = r.i(), channels = r.i();
        const float azimuth = r.f(), elevation = r.f(), distance = r.f(), width = r.f(), gain = r.f();
        const int mode = r.i(), lock = r.i();
        sl_set_source(index, channels, azimuth, elevation, distance, width, gain, mode, lock, r.f());
        break;
      }
      case wire::kSends: {
        const int index = r.i();
        const float bass = r.f();
        const int count = std::min(std::max(r.i(), 0), int32_t(SpeakerPanner::kChannels));
        const float* levels = r.span<float>(size_t(count));
        if (!levels) return;
        std::copy_n(levels, count, sl_sends_buffer());
        sl_set_sends(index, bass, count);
        break;
      }
      case wire::kBox: {
        const int index = r.i(), on = r.i();
        const float size = r.f(), snap = r.f();
        sl_set_box(index, on, size, snap, r.i());
        break;
      }
      case wire::kRoomParts: {
        const int index = r.i();
        const float early = r.f();
        sl_set_room_parts(index, early, r.f());
        break;
      }
      case wire::kListenTo: {
        const int channels = r.i();
        sl_listen_to(channels, r.i());
        break;
      }
      case wire::kForgetLoudness: sl_forget_loudness(); break;
      case wire::kListener: {
        const float yaw = r.f(), pitch = r.f();
        sl_set_listener(yaw, pitch, r.f());
        break;
      }
      case wire::kSpeakerTrim: {
        const int channel = r.i();
        const float delay = r.f(), gain = r.f(), low = r.f(), mid = r.f();
        sl_set_speaker_trim(channel, delay, gain, low, mid, r.f());
        break;
      }
      case wire::kSpeakerCheck: sl_check_speaker(r.i()); break;
      case wire::kDither: dithered = r.i() != 0; break;
      case wire::kBody: {
        const int index = r.i();
        const float facing = r.f(), opening = r.f(), muffle = r.f();
        const int doppler = r.i();
        sl_set_body(index, facing, opening, muffle, doppler, r.i());
        break;
      }
      case wire::kRemoveSource:
        sl_remove_source(r.i());
        break;
      case wire::kEffects: {
        const int index = r.i(), count = std::min(std::max(r.i(), 0), kFxTypes);
        const float* slots = r.span<float>(size_t(count) * kFxFloats);
        if (!slots) return;
        std::copy(slots, slots + count * kFxFloats, sl_effects_buffer());
        sl_set_effects(index, count);
        break;
      }
      case wire::kPath: {
        const int index = r.i(), through = r.i(), count = std::min(std::max(r.i(), 0), int(Engine::kMaxPathPoints));
        const float* points = r.span<float>(size_t(count) * 4);
        if (!points) return;
        std::copy(points, points + count * 4, sl_path_buffer());
        sl_set_path(index, count, through);
        break;
      }
      case wire::kLayout:
        sl_set_layout(r.i());
        break;
      case wire::kReverb: {
        const float seconds = r.f(), damping = r.f();
        sl_set_reverb(seconds, damping, r.f());
        break;
      }
      case wire::kSpace: {
        const int slot = r.i();
        const float gain = r.f();
        const int count = std::min(std::max(r.i(), 0), int(harmattan::kParams));
        const float* p = r.span<float>(size_t(count));
        if (!p) return;
        std::copy(p, p + count, sl_space_params());
        sl_set_space(slot, gain);
        break;
      }
      case wire::kRemoveSpace:
        sl_remove_space(r.i());
        break;
      case wire::kMaster: {
        float v[6];
        for (float& x : v) x = r.f();
        const int style = r.i(), on = r.i();
        const float width = r.f(), lows = r.f();
        sl_set_master(v[0], v[1], v[2], v[3], v[4], v[5], style, on, width, lows, r.f());
        break;
      }
      case wire::kEnvironment: {
        const int on = r.i();
        const float* p = r.span<float>(Engine::kEnvironment);
        if (!p) return;
        std::copy(p, p + Engine::kEnvironment, sl_environment_params());
        sl_set_environment(on);
        break;
      }
      case wire::kShortFilters:
        sl_set_short_filters(r.i());
        break;
      case wire::kContourListen: {
        const int index = r.i();
        sl_contour_listen(index, r.i());
        break;
      }
      default:
        break;
    }
  }

  // A room's parts hold its channels one after the other; two go in each block.
  void takeRooms() {
    // A render hears each room from its first frame.
    int left = offline ? 1 << 30 : 2;
    for (int space = 0; space < 3 && left; ++space) {
      Command* c = rooms[space];
      if (!c) continue;
      wire::Reader r(c->payload.data(), c->payload.size());
      r.i();
      const int frames = r.i(), channels = r.i();
      const float* samples = r.span<float>(size_t(std::max(0, frames)) * size_t(std::max(0, channels)));
      for (; left && samples && roomNext[space] < roomParts[space]; --left) {
        const int part = roomNext[space]++;
        const int start = sl_room_part_start(space, part);
        float* staging = sl_room_staging(space);
        for (int ch = 0; ch < channels; ++ch) {
          const int n = std::min(1024, frames - start);
          std::copy(samples + size_t(ch) * frames + start, samples + size_t(ch) * frames + start + n, staging + ch * 1024);
        }
        sl_room_take(space, part);
      }
      if (!samples || roomNext[space] == roomParts[space]) retire(c), rooms[space] = nullptr;
    }
  }

  void retire(Command* c) {
    // The ring is as long as the one commands come in by, and emptied before each send.
    spent.push(c);
  }

  void adopt(Song* next) {
    if (song) oldSongs.push(song);
    song = next;
    published.store(song, std::memory_order_release);
  }

  void take() {
    for (int n = 0; n < 8192; ++n) {
      Command* c = incoming.pop();
      if (!c) return;
      wire::Reader r(c->payload.data(), c->payload.size());
      bool keep = false;
      switch (c->op) {
        case wire::kLoad:
          for (int i = 0; i < kSources; ++i) sl_remove_source(i);
          sl_reset();
          if (lanes) oldLanes.push(lanes), lanes = nullptr;
          adopt(c->song.release());
          position = stalls = 0;
          fade = 0;
          seekTo = -1;
          playing = looping = false;
          std::fill(std::begin(fed), std::end(fed), 0);
          break;
        case wire::kClips:
          adopt(c->song.release());
          position = std::min(position, std::max(0, song->length - kBlock));
          std::fill(std::begin(fed), std::end(fed), 0);
          break;
        case wire::kPlay:
          playing = true;
          started = false;
          jumped = true;
          break;
        case wire::kPause:
          // It was heard only up to here.
          if (playing && seekTo < 0) {
            position -= behind;
            if (looping && wrapped && position < loopFrom) position += int(loopTo - loopFrom);
            position = std::max(0, position);
            std::fill(std::begin(fed), std::end(fed), 0);
          }
          playing = false;
          jumped = true;
          break;
        case wire::kSeek:
          if (song) seekTo = std::max(0.0, std::min(std::floor(r.d()), double(song->length - 1)));
          jumped = true;
          break;
        case wire::kLoop: {
          const double from = r.d(), want = r.d();
          const bool on = r.i() != 0;
          const double length = song ? song->length : 0;
          loopTo = std::min(want > 0 ? want : length, length);
          loopFrom = std::max(0.0, std::min(from, loopTo - kBlock));
          wrapped = false;
          looping = on && loopTo > kBlock;
          std::fill(std::begin(fed), std::end(fed), 0);
          break;
        }
        case wire::kLevel: {
          const int level = r.i();
          sl_set_head_taps(level >= 1 ? 128 : 256);
          sl_set_short_tail(level >= 2);
          break;
        }
        case wire::kTimeline:
          if (lanes) oldLanes.push(lanes);
          lanes = c->lanes.release();
          break;
        case wire::kHearing:
          if (hearing) oldHearings.push(hearing);
          hearing = c->hearing.release();
          break;
        case wire::kOutputs: {
          const int channels = r.i();
          speakers = channels > 2 ? std::min(channels, kOutputs) : 0;
          sl_set_live_speakers(speakers > 0);
          break;
        }
        case wire::kMonitor:
          monitorGain = r.f();
          monitorMono = r.i() != 0;
          break;
        case wire::kOnce:
          if (once) retire(once);
          once = c;
          onceAt = 0;
          keep = true;
          break;
        case wire::kDraw:
          faceIndex = r.i();
          faceType = r.i();
          break;
        case wire::kRoom: {
          const int space = r.i(), frames = r.i(), channels = r.i();
          if (space < 0 || space > 2) break;
          if (rooms[space]) retire(rooms[space]), rooms[space] = nullptr;
          roomParts[space] = sl_room_begin(space, frames, channels);
          roomNext[space] = 0;
          if (roomParts[space]) rooms[space] = c, keep = true;
          break;
        }
        default:
          engineCall(c->op, r);
          changes.fetch_add(1, std::memory_order_relaxed);
          // What was just set by hand holds until a lane next changes it, so give lanes the last word.
          if (lanes && c->payload.size() >= 4) {
            const int index = wire::Reader(c->payload.data(), 4).i();
            for (Lane& l : *lanes)
              if (l.op == c->op && l.index == index) l.applied = -1;
          }
          break;
      }
      if (!keep) retire(c);
    }
  }

  void applyLanes(double time) {
    if (!lanes) return;
    for (Lane& l : *lanes) {
      const auto after = std::upper_bound(l.events.begin(), l.events.end(), time,
                                          [](double t, const Event& e) { return t < e.frame; });
      const int now = int(after - l.events.begin()) - 1;
      if (now < 0 || now == l.applied) continue;
      l.applied = now;
      engineCall(l.op, wire::Reader(l.events[size_t(now)].payload.data(), l.events[size_t(now)].payload.size()));
    }
  }

  // The number of the piece at `index`, once the reader has it.
  const std::vector<float>* piece(int index, int sound) const {
    for (const Slot& slot : song->slots)
      if (slot.want.load(std::memory_order_relaxed) == index && slot.have.load(std::memory_order_acquire) == index)
        return &slot.data[size_t(sound)];
    return nullptr;
  }

  int endOf(int at) const { return looping && at < loopTo ? int(loopTo) : song->length; }

  // Keeps the current piece and the next ones that will be played asked for.
  void request() {
    int stop = endOf(position), at = position;
    int wanted[kSlots];
    for (int& w : wanted) {
      w = at < song->length ? at / kChunk : -1;
      if (at >= song->length) continue;
      at = (w + 1) * kChunk;
      if (at < stop) continue;
      at = looping ? int(loopFrom) : song->length;
      if (looping) stop = int(loopTo);
    }
    for (int index : wanted) {
      if (index < 0) continue;
      bool held = false;
      for (const Slot& slot : song->slots) held |= slot.want.load(std::memory_order_relaxed) == index;
      if (held) continue;
      for (Slot& slot : song->slots) {
        const int has = slot.want.load(std::memory_order_relaxed);
        if (has >= 0 && std::find(std::begin(wanted), std::end(wanted), has) != std::end(wanted)) continue;
        slot.want.store(index, std::memory_order_release);
        break;
      }
    }
  }

  // Copies `count` samples of a sound from `from` in the song, going round the loop.
  void copy(int sound, bool key, int from, int count, int end) {
    const int channels = song->tracks[size_t(sound)].channels;
    for (int ch = 0; ch < channels; ++ch) {
      float* input = key ? sl_key(sound, ch) : sl_input(sound, ch);
      int index = -1;
      const std::vector<float>* data = nullptr;
      for (int i = 0; i < count; ++i) {
        int at = from + i;
        double gain = 1;
        if (looping) {
          bool again = wrapped;
          int stop = end;
          if (at >= end) {
            at = int(loopFrom) + (at - end) % int(loopTo - loopFrom);
            again = true;
            stop = int(loopTo);
          }
          if (again && at >= loopFrom && at - loopFrom < kSeam) gain = (at - loopFrom + 0.5) / kSeam;
          if (stop - at <= kSeam) gain *= (stop - at - 0.5) / kSeam;
        } else if (at >= end) {
          input[i] = 0;
          continue;
        }
        const int wanted = at / kChunk;
        if (wanted != index) data = piece(index = wanted, sound);
        input[i] = data ? float(gain * (*data)[size_t(ch * kChunk + at - index * kChunk)]) : 0.f;
      }
    }
  }

  bool arrived(int from, int to, int end) const {
    for (int index = from / kChunk; index * kChunk < std::min(to, end); ++index)
      if (!piece(index, 0)) return false;
    if (looping && to > end)
      for (int index = int(loopFrom) / kChunk; index * kChunk < loopFrom + to - end; ++index)
        if (index * kChunk < loopTo && !piece(index, 0)) return false;
    return true;
  }

  // As fillInputs in app/src/audio/chunks.ts.
  bool fillInputs() {
    const int n = sources();
    int lead = 0;
    for (int s = 0; s < n; ++s) lead = std::max({lead, sl_lead(s), sl_key_ahead(s)});
    const int end = endOf(position);
    if (!arrived(position, position + lead + kBlock, end)) return false;
    for (int s = 0; s < n; ++s) {
      const int ahead = sl_lead(s);
      for (int done = fed[s]; done < ahead; done += kBlock) {
        const int count = std::min(kBlock, ahead - done);
        copy(s, false, position + done, count, end);
        sl_set_feed_time(s, position + done);
        sl_run_inserts(s, count);
      }
      fed[s] = ahead;
      copy(s, false, position + ahead, kBlock, end);
      sl_set_feed_time(s, position + ahead);

      const int listened = sl_key_ahead(s);
      const int k = n + s;
      if (listened < 0) {
        fed[k] = 0;
        continue;
      }
      for (int done = fed[k]; done < listened; done += kBlock) {
        copy(s, true, position + done, kBlock, end);
        sl_push_key(s);
      }
      fed[k] = listened;
      copy(s, true, position + listened, kBlock, end);
    }
    return true;
  }

  void silence() {
    std::fill(std::begin(fed), std::end(fed), 0);
    for (int s = 0; s < sources(); ++s)
      for (int ch = 0; ch < 2; ++ch) {
        std::fill(sl_input(s, ch), sl_input(s, ch) + kBlock, 0.f);
        std::fill(sl_key(s, ch), sl_key(s, ch) + kBlock, 0.f);
      }
  }

  void fillFromSong() {
    if (seekTo >= 0 && fade == 0) {
      position = int(seekTo);
      seekTo = -1;
      started = false;
      wrapped = false;
      std::fill(std::begin(fed), std::end(fed), 0);
    }
    if (!song || song->length == 0 || song->tracks.empty()) return silence();
    // Past its end a render goes on with nothing going in, as app/src/audio/offline.ts does.
    if (offline && position >= song->length) {
      position += kBlock;
      return silence();
    }
    request();
    const float target = playing && seekTo < 0 ? 1.f : 0.f;
    waiting = false;
    if (target == 0 && fade == 0) return silence();
    if (!fillInputs()) {
      if (started) ++stalls;
      started = false;
      waiting = true;
      fade = 0;
      return silence();
    }
    started = true;
    // A song played from the very start comes out exactly as it is exported.
    const float from = position == 0 && fade == 0 && target == 1 ? 1.f : fade;
    const float to = target == 1 ? std::min(1.f, float(from + kFadeStep)) : std::max(0.f, float(from - kFadeStep));
    fade = to;
    if (from != 1 || to != 1) {
      for (int s = 0; s < sources(); ++s)
        for (int ch = 0; ch < song->tracks[size_t(s)].channels; ++ch) {
          float* input = sl_input(s, ch);
          for (int i = 0; i < kBlock; ++i) input[i] *= from + ((to - from) * float(i + 1)) / kBlock;
        }
    }
    const int end = endOf(position);
    position += kBlock;
    if (position >= end && !offline) {
      if (looping) {
        position = int(loopFrom) + (position - end) % int(loopTo - loopFrom);
        wrapped = true;
      } else {
        position = 0;
        playing = false;
        fade = 0;
        std::fill(std::begin(fed), std::end(fed), 0);
      }
    }
  }

  void measure(double ms) {
    loadSum += ms;
    loadWorst = std::max(loadWorst, ms);
    ++loadBins[std::min(199, int(ms * 20))];
    if (++loadCount < int(10 * kRate / kBlock)) return;
    load = float(loadSum / loadCount);
    // 999 blocks in 1000 finished within this.
    int above = loadCount / 1000, bin = 199;
    while (bin > 0 && above >= loadBins[bin]) above -= loadBins[bin--];
    slow = float((bin + 1) / 20.0);
    ++windows;
    loadSum = loadWorst = 0;
    loadCount = 0;
    std::fill(std::begin(loadBins), std::end(loadBins), 0);
  }

  void block() {
    const auto before = std::chrono::steady_clock::now();
    engine = own;
    take();
    const double time = seekTo >= 0 && fade == 0 ? seekTo : position;
    sl_set_time(time / kRate);
    applyLanes(time);
    takeRooms();
    const bool was = playing;
    fillFromSong();
    sl_process();
    std::copy(sl_output(0), sl_output(0) + kBlock, fifo[0]);
    std::copy(sl_output(1), sl_output(1) + kBlock, fifo[1]);
    for (int c = 0; c < speakers; ++c) std::copy_n(sl_feed(c), kBlock, fed_out[c]);
    int at = ringAt.load(std::memory_order_relaxed);
    for (int i = 0; i < kBlock; ++i) {
      peaks[0] = std::max(peaks[0], std::fabs(fifo[0][i]));
      peaks[1] = std::max(peaks[1], std::fabs(fifo[1][i]));
      ring[at] = 0.5f * (fifo[0][i] + fifo[1][i]);
      at = (at + 1) % kSpectrum;
    }
    ringAt.store(at, std::memory_order_release);
    hear();
    if (was) measure(std::chrono::duration<double, std::milli>(std::chrono::steady_clock::now() - before).count());
    if (++blocks >= 16 && reportLock.try_lock()) {
      blocks = 0;
      shared.frame = seekTo >= 0 ? seekTo : position;
      shared.playing = playing;
      shared.waiting = waiting;
      shared.stalls = stalls;
      shared.overflow = sl_overflow();
      shared.lufs = sl_momentary_lufs();
      shared.truePeak = std::max(shared.truePeak, sl_take_true_peak());
      for (int e = 0; e < 2; ++e) shared.ears[e] = std::max(shared.ears[e], peaks[e]), peaks[e] = 0;
      const float* levels = sl_take_levels();
      std::copy(levels, levels + kLevels, shared.levels);
      const float* readings = sl_take_readings();
      std::copy(readings, readings + kReadings, shared.readings);
      shared.load = load;
      shared.slow = slow;
      shared.windows = windows;
      if (faceIndex >= 0) {
        if (faceType == int(Fx::Contour)) {
          sl_contour_tap(faceIndex);
          std::copy(sl_contour_read(), sl_contour_read() + kContourValues, face.begin());
        } else {
          const float* meter = sl_read_meter(faceIndex, faceType);
          std::copy(meter, meter + 3, face.begin());
        }
        faceFresh = true;
      }
      lastFrame.store(shared.frame, std::memory_order_relaxed);
      reportLock.unlock();
    }
  }

  // The level and mono of the headphones, and whatever place the mix is being heard in.
  void hear() {
    if (speakers) {
      // Loudspeakers take the level alone: headphone correction and places are not theirs.
      const float step = 1 - std::exp(-1.f / float(0.015 * kRate));
      for (int i = 0; i < kBlock; ++i) {
        gainNow += step * (monitorGain - gainNow);
        for (int c = 0; c < speakers; ++c) fed_out[c][i] *= gainNow;
      }
      if (once) retire(once), once = nullptr;
      return;
    }
    if (hearing) hearing->run(fifo[0], fifo[1], kBlock);
    const float step = 1 - std::exp(-1.f / float(0.015 * kRate));
    for (int i = 0; i < kBlock; ++i) {
      gainNow += step * (monitorGain - gainNow);
      if (monitorMono) fifo[0][i] = fifo[1][i] = 0.5f * (fifo[0][i] + fifo[1][i]);
      fifo[0][i] *= gainNow;
      fifo[1][i] *= gainNow;
    }
    if (!once) return;
    wire::Reader r(once->payload.data(), once->payload.size());
    const size_t frames = size_t(std::max(0, r.i()));
    const float* left = r.span<float>(frames);
    const float* right = r.span<float>(frames);
    for (int i = 0; i < kBlock && left && right && onceAt < frames; ++i, ++onceAt) {
      fifo[0][i] += left[onceAt];
      fifo[1][i] += right[onceAt];
    }
    if (!left || !right || onceAt >= frames) retire(once), once = nullptr;
  }
};

Host::Host(std::string audio, std::string imported) : impl_(std::make_unique<Impl>(std::move(audio), std::move(imported))) {}
Host::~Host() = default;

void Host::send(const uint8_t* data, size_t size) { impl_->send(data, size); }

void Host::behind(int frames) { impl_->behind = frames; }

bool Host::jumped() { return std::exchange(impl_->jumped, false); }

unsigned Host::changes() const { return impl_->changes.load(std::memory_order_relaxed); }

double Host::at() const { return impl_->seekTo >= 0 ? impl_->seekTo : impl_->position; }

Report Host::report() {
  impl_->collect();
  std::lock_guard<std::mutex> lock(impl_->reportLock);
  const Report out = impl_->shared;
  impl_->shared.truePeak = 0;
  impl_->shared.ears[0] = impl_->shared.ears[1] = 0;
  return out;
}

void Host::recent(float* out) const {
  const int at = impl_->ringAt.load(std::memory_order_acquire);
  for (int i = 0; i < kSpectrum; ++i) out[i] = impl_->ring[(at + i) % kSpectrum];
}

bool Host::drawn(std::vector<float>& out, int& index, int& type) {
  std::lock_guard<std::mutex> lock(impl_->reportLock);
  if (!impl_->faceFresh) return false;
  impl_->faceFresh = false;
  out = impl_->face;
  index = impl_->faceIndex;
  type = impl_->faceType;
  return true;
}

void Host::render(float* left, float* right, int frames) {
  float* const ears[2] = {left, right};
  render(ears, 2, frames);
}

void Host::render(float* const* out, int channels, int frames) {
  Impl& s = *impl_;
  for (int i = 0; i < frames; ++i) {
    if (s.fifoAt == kBlock) {
      // Never waits: should the control thread be emptying the queue, this block is silent.
      if (s.atWork.test_and_set(std::memory_order_acquire)) {
        std::fill(s.fifo[0], s.fifo[0] + kBlock, 0.f);
        std::fill(s.fifo[1], s.fifo[1] + kBlock, 0.f);
        for (auto& c : s.fed_out) std::fill(c, c + kBlock, 0.f);
      } else {
        s.block();
        s.atWork.clear(std::memory_order_release);
      }
      s.fifoAt = 0;
    }
    if (channels > 2 && s.speakers) {
      for (int c = 0; c < channels; ++c) out[c][i] = c < s.speakers ? s.fed_out[c][s.fifoAt] : 0.f;
    } else {
      for (int c = 0; c < channels; ++c) out[c][i] = c < 2 ? s.fifo[c][s.fifoAt] : 0.f;
    }
    ++s.fifoAt;
  }
}

size_t Host::audioBytes() const { return impl_->audioBytes; }

bool Host::dithered() const { return impl_->dithered; }

void Host::offline() {
  impl_->offline = true;
  engine = impl_->own;
  sl_set_high_quality(1);
}

void Host::feed(int which, const std::vector<int>& bedded) {
  engine = impl_->own;
  sl_set_feed(which);
  for (const int source : bedded) sl_set_bedded(source);
}

const float* Host::fed(int channel) const {
  engine = impl_->own;
  return sl_feed(channel);
}

const float* Host::object(int source, int channel) const {
  engine = impl_->own;
  return sl_object(source, channel);
}

const float* Host::objectPlace(int source, int channel) const {
  engine = impl_->own;
  return sl_object_place(source, channel);
}

int Host::latency() const { return impl_->own->latency(); }

void Host::waitForAudio() {
  // A render composes what is wanted itself, not to wait on the reader's clock.
  if (impl_->offline) {
    std::lock_guard<std::mutex> lock(impl_->readerLock);
    std::map<std::string, stored::File> files;
    if (Song* s = impl_->published.load()) {
      for (Slot& slot : s->slots) {
        const int want = slot.want.load();
        if (want >= 0 && slot.have.load() != want) impl_->fill(*s, slot, want, files);
      }
    }
    for (auto& f : files)
      if (f.second.file) std::fclose(f.second.file);
    return;
  }
  for (int tries = 0; tries < 1000; ++tries) {
    bool all = true;
    if (Song* song = impl_->published.load())
      for (const Slot& slot : song->slots) all &= slot.want.load() < 0 || slot.have.load() == slot.want.load();
    if (all) return;
    std::this_thread::sleep_for(std::chrono::milliseconds(2));
  }
}

}  // namespace native
