#pragma once
#include <sys/resource.h>
#include <algorithm>
#include <atomic>
#include <chrono>
#include <cstdint>
#include <functional>
#include <thread>
#include <vector>

// Mixes ahead of the headphones on a thread of its own, into a queue the audio callback only
// copies from. A block that takes long, or a thread the system has put aside, then costs some of
// what is in hand rather than a gap. About 200 ms is kept in hand, and 40 ms while something is
// being changed, so that a sound under the finger is heard where the finger is. The queue shortens
// by being played out, never by leaving any of it out, so there is nothing to click.
//
// What the mixer must have, besides render(): behind(frames), to be told before each block how much
// of what it has made is still to be heard; jumped(), true once after a block that moved the
// transport; changes(), which counts the settings it has been given; and at(), where in the song
// its next block begins.
template <class Mixer>
class Ahead {
 public:
  static constexpr int kBlock = 128;
  static constexpr int kFull = 9600;    // 200 ms
  static constexpr int kShort = 1920;   // 40 ms
  static constexpr int kFade = 128;
  static constexpr int kMost = 24;

  // `timed` is told how long each block took to mix, in seconds, on the mixing thread; `begun` is
  // run once on that thread, for what the system wants to know of it.
  explicit Ahead(Mixer& mixer, std::function<void(double)> timed = {}, std::function<void()> begun = {})
      : mixer_(mixer), timed_(std::move(timed)), begun_(std::move(begun)) {
    thread_ = std::thread([this] { mix(); });
  }

  ~Ahead() {
    stop_ = true;
    thread_.join();
  }

  Ahead(const Ahead&) = delete;

  // ---- the audio callback: takes no lock and allocates nothing ----

  void read(float* left, float* right, int frames) {
    float* const ears[2] = {left, right};
    read(ears, 2, frames);
  }

  void read(float* const* out, int channels, int frames) {
    int64_t from = read_.load(std::memory_order_relaxed);
    const int64_t made = written_.load(std::memory_order_acquire);
    const int64_t skip = skip_.load(std::memory_order_acquire);
    for (int i = 0; i < frames; ++i) {
      // The transport has moved: what was queued before it fades out and the rest is left.
      if (skip > from && leaving_ == 0) leaving_ = int(std::min<int64_t>(kFade, skip - from));
      if (from < made) {
        float gain = 1;
        if (leaving_ > 0) gain = float(leaving_ - 1) / kFade;
        else if (arriving_ > 0) gain = 1 - float(--arriving_) / kFade;
        const int at = int(from & (kSize - 1));
        for (int c = 0; c < channels; ++c) out[c][i] = gain * ring(c)[at];
        ++from;
        if (leaving_ > 0 && --leaving_ == 0) from = std::max(from, skip), arriving_ = kFade;
        dry_ = false;
      } else {
        for (int c = 0; c < channels; ++c) out[c][i] = 0;
        // Nothing to hand over once mixing has begun is a gap, counted once however long it is.
        if (filled_ && !dry_) gaps_.fetch_add(1, std::memory_order_relaxed), arriving_ = kFade;
        dry_ = true;
      }
    }
    read_.store(from, std::memory_order_release);
  }

  // ---- any thread ----

  // Frames mixed and not yet handed to the device.
  int queued() const { return int(std::max<int64_t>(0, written_.load() - read_.load())); }
  int64_t written() const { return written_.load(); }
  int64_t handed() const { return read_.load(); }
  int gaps() const { return gaps_.load(); }

  // Where in the song the sample now being handed over came from.
  double heard() const {
    const int64_t at = read_.load(std::memory_order_acquire);
    const int64_t block = std::max<int64_t>(0, std::min(at, written_.load(std::memory_order_acquire) - 1)) / kBlock;
    return where_[block & (kBlocks - 1)].load(std::memory_order_relaxed) + double(at - block * kBlock);
  }

  // How many channels are mixed and read: the device's. Set while nothing is being read.
  void setChannels(int channels) { channels_.store(std::max(2, std::min(channels, kMost))); }

  // The device is taking samples, or has stopped. While it has stopped, nothing is mixed.
  void run(bool on) { running_ = on; }

 private:
  static constexpr int kSize = 16384;
  static constexpr int kBlocks = kSize / kBlock;

  void mix() {
    setpriority(PRIO_PROCESS, 0, -19);
    if (begun_) begun_();
    unsigned seen = mixer_.changes();
    auto changed = std::chrono::steady_clock::time_point();
    float block[kMost][kBlock];
    float* mixed[kMost];
    for (int c = 0; c < kMost; ++c) mixed[c] = block[c];
    while (!stop_) {
      const auto now = std::chrono::steady_clock::now();
      const unsigned changes = mixer_.changes();
      if (changes != seen) seen = changes, changed = now;
      const int target = now - changed < std::chrono::milliseconds(500) ? kShort : kFull;
      const int64_t made = written_.load(std::memory_order_relaxed);
      if (running_ && made - read_.load(std::memory_order_acquire) >= target) filled_ = true;
      if (!running_ || made - read_.load(std::memory_order_acquire) >= target) {
        std::this_thread::sleep_for(std::chrono::milliseconds(2));
        continue;
      }
      mixer_.behind(queued());
      const double at = mixer_.at();
      const int channels = channels_.load();
      mixer_.render(mixed, channels, kBlock);
      const bool moved = mixer_.jumped();
      const int start = int(made & (kSize - 1));
      for (int c = 0; c < channels; ++c) std::copy(block[c], block[c] + kBlock, ring(c) + start);
      where_[(made / kBlock) & (kBlocks - 1)].store(moved ? mixer_.at() - kBlock : at, std::memory_order_relaxed);
      // Just after a jump there is little in hand, and running short then is no fault of the phone's.
      if (moved) filled_ = false, skip_.store(made, std::memory_order_release);
      written_.store(made + kBlock, std::memory_order_release);
      if (timed_) timed_(std::chrono::duration<double>(std::chrono::steady_clock::now() - now).count());
    }
  }

  Mixer& mixer_;
  const std::function<void(double)> timed_;
  const std::function<void()> begun_;
  float* ring(int channel) { return ring_.data() + size_t(channel) * kSize; }

  std::vector<float> ring_ = std::vector<float>(size_t(kMost) * kSize, 0.f);
  std::atomic<int> channels_{2};
  std::atomic<double> where_[kBlocks] = {};
  std::atomic<int64_t> written_{0}, read_{0}, skip_{0};
  std::atomic<int> gaps_{0};
  std::atomic<bool> running_{false}, stop_{false}, filled_{false};
  // The callback's own.
  int leaving_ = 0, arriving_ = 0;
  bool dry_ = false;
  std::thread thread_;
};
