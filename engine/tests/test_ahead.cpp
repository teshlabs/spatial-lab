// Mixing ahead of the device: nothing lost or repeated, late blocks ridden out, the queue
// shortened while settings change, a jump faded over, and no allocation where the device reads.
#include <chrono>
#include <cstdlib>
#include <new>
#include <thread>
#include <utility>
#include <vector>
#include "check.h"
#include "native/ahead.h"

static std::atomic<long> allocations{0};
static thread_local bool counting = false;
void* operator new(size_t n) {
  if (counting) ++allocations;
  if (void* p = std::malloc(n ? n : 1)) return p;
  throw std::bad_alloc();
}
void operator delete(void* p) noexcept { std::free(p); }
void operator delete(void* p, size_t) noexcept { std::free(p); }

namespace {

// A mixer whose sample is the number of its place in the song, so that anything lost shows.
struct Counting {
  double position = 0;
  std::atomic<unsigned> changed{0};
  std::atomic<double> jumpTo{-1};
  std::atomic<int> slowEvery{0}, slowMs{0};
  int blocks = 0, told = 0;
  bool moved = false;

  void behind(int frames) { told = frames; }
  bool jumped() { return std::exchange(moved, false); }
  unsigned changes() const { return changed; }
  double at() const { return position; }
  void render(float* const* out, int channels, int frames) {
    const double to = jumpTo.exchange(-1);
    if (to >= 0) position = to, moved = true;
    if (slowEvery && ++blocks % slowEvery == 0) std::this_thread::sleep_for(std::chrono::milliseconds(slowMs));
    for (int i = 0; i < frames; ++i, ++position)
      for (int c = 0; c < channels; ++c) out[c][i] = float(position + 1000000 * c);
  }
};

// Plays `ms` of what a device would ask for, in bursts at the rate it would ask.
std::vector<float> play(Ahead<Counting>& ahead, int ms, int* deepest = nullptr) {
  std::vector<float> heard;
  heard.reserve(size_t(ms + 8) * 48);
  constexpr int kBurst = 192;   // 4 ms
  auto next = std::chrono::steady_clock::now();
  for (int done = 0; done < ms; done += 4) {
    float left[kBurst], right[kBurst];
    counting = true;
    ahead.read(left, right, kBurst);
    counting = false;
    heard.insert(heard.end(), left, left + kBurst);
    if (deepest) *deepest = ahead.queued();
    next += std::chrono::milliseconds(4);
    std::this_thread::sleep_until(next);
  }
  return heard;
}

// Whether the samples after the first that is not silence follow one another.
bool unbroken(const std::vector<float>& heard) {
  size_t i = 0;
  while (i < heard.size() && heard[i] == 0) ++i;
  for (i += Ahead<Counting>::kFade + 1; i < heard.size(); ++i)
    if (heard[i] != heard[i - 1] + 1) return false;
  return heard.size() > 1000;
}

}  // namespace

int main() {
  Counting mixer;
  mixer.position = 1;
  {
    Ahead<Counting> ahead(mixer);
    ahead.run(true);
    std::this_thread::sleep_for(std::chrono::milliseconds(50));
    near("about 200 ms is mixed ahead", ahead.queued() / 48.0, 200, 4);

    // Every 40th block takes 120 ms: far longer than the device's own buffer.
    mixer.slowMs = 120;
    mixer.slowEvery = 150;
    std::vector<float> heard = play(ahead, 1500);
    mixer.slowEvery = 0;
    expect(unbroken(heard), "blocks of 120 ms are ridden out with nothing lost");
    expect(ahead.gaps() == 0, "and no gap");

    // Settings changing: the queue runs down to 40 ms by being played.
    int queued = 0;
    heard.clear();
    for (int i = 0; i < 8; ++i) {
      ++mixer.changed;
      const std::vector<float> more = play(ahead, 60, &queued);
      heard.insert(heard.end(), more.begin(), more.end());
    }
    near("40 ms in hand while a sound is dragged", queued / 48.0, 40, 8);
    expect(unbroken(heard) && ahead.gaps() == 0, "shortened without a gap or a jump");
    play(ahead, 700, &queued);
    near("200 ms again once it is let go", queued / 48.0, 200, 8);

    // A seek: what was queued is left, faded out, and the new place faded in.
    const double before = ahead.heard();
    mixer.jumpTo = 10000000;
    heard = play(ahead, 100);
    size_t at = 0;
    while (at < heard.size() && heard[at] < 9000000) ++at;
    expect(at < 48 * 20, "the new place is heard within 20 ms");
    bool faded = at < heard.size();
    for (size_t i = at + Ahead<Counting>::kFade + 1; i < heard.size(); ++i) faded = faded && heard[i] == heard[i - 1] + 1;
    expect(faded, "and plays on from there");
    expect(ahead.heard() > 10000000 && before < 1000000, "the place reported is the one being heard");

    // A block that takes longer than all that is in hand is a gap, counted once, and it recovers.
    play(ahead, 400);
    mixer.slowMs = 400;
    mixer.slowEvery = mixer.blocks + 1;
    heard = play(ahead, 450);
    mixer.slowEvery = 0;
    heard = play(ahead, 400);
    expect(ahead.gaps() == 1, "a block of 400 ms is one gap");
    expect(allocations == 0, "the device's side allocates nothing");
  }
  return result();
}
