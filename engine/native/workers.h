#pragma once
#include <linux/futex.h>
#include <sys/resource.h>
#include <sys/syscall.h>
#include <unistd.h>
#include <atomic>
#include <chrono>
#include <climits>
#include <cstdint>
#include <thread>
#include <vector>
#include "../core/lanes.h"

// The threads the engine is lent on Linux and Android. The audio thread publishes a block's
// lanes, takes one itself and then any that no helper has claimed, so a helper that the system
// has not woken costs nothing but its share of the speed-up. It waits only for lanes already
// being worked, and takes no lock.
class Workers {
 public:
  // `count` threads besides the caller's, at most kLanes - 1.
  explicit Workers(int count) : count_(count < 0 ? 0 : count < kLanes - 1 ? count : kLanes - 1) {
    threads_.reserve(size_t(count_));
    for (int i = 0; i < count_; ++i) threads_.emplace_back([this] { help(); });
  }

  ~Workers() {
    stop_.store(true);
    wake();
    for (std::thread& t : threads_) t.join();
  }

  Workers(const Workers&) = delete;

  // Wakes the helpers without a job, as the system sometimes does by itself. For the tests.
  void wakeForNothing() { syscall(SYS_futex, reinterpret_cast<uint32_t*>(&job_), FUTEX_WAKE_PRIVATE, INT_MAX, nullptr, nullptr, 0); }

  // One helper for each processor core to spare, up to what the engine can use.
  static int spare() {
    const int cores = int(std::thread::hardware_concurrency());
    return cores > kLanes ? kLanes - 1 : cores > 1 ? cores - 1 : 0;
  }

  Helpers helpers() {
    if (threads_.empty()) return {};
    return {int(threads_.size()) + 1, [](void* with, void (*work)(void*, int), void* arg) {
              static_cast<Workers*>(with)->run(work, arg);
            }, this};
  }

 private:
  // How long a helper watches for the next job before it sleeps. A block's two stages follow
  // closely on each other, as do the blocks of one callback.
  static constexpr std::chrono::microseconds kWatch{200};

  void run(void (*work)(void*, int), void* arg) {
    const int lanes = int(threads_.size()) + 1;
    work_ = work;
    arg_ = arg;
    done_.store(0, std::memory_order_relaxed);
    const uint32_t job = job_.load(std::memory_order_relaxed) + 1;
    claim_.store(uint64_t(job) << 32 | 1, std::memory_order_release);   // lane 0 is the caller's
    job_.store(job, std::memory_order_release);
    wake();
    work(arg, 0);
    int mine = 0;
    for (int lane; (lane = claim()) >= 0; ++mine) work(arg, lane);
    while (done_.load(std::memory_order_acquire) < lanes - 1 - mine) std::this_thread::yield();
  }

  // A lane of the current job that nobody has, or -1.
  int claim() {
    uint64_t now = claim_.load(std::memory_order_acquire);
    // count_, not threads_.size(): helpers ask while the list is still being filled.
    while (int(now & 0xffffffffu) <= count_)
      if (claim_.compare_exchange_weak(now, now + 1, std::memory_order_acq_rel)) return int(now & 0xffffffffu);
    return -1;
  }

  void help() {
    setpriority(PRIO_PROCESS, 0, -16);   // as audio threads run; refused where not allowed
    uint32_t seen = 0;
    while (!stop_.load(std::memory_order_relaxed)) {
      const auto until = std::chrono::steady_clock::now() + kWatch;
      while (job_.load(std::memory_order_acquire) == seen && std::chrono::steady_clock::now() < until)
        std::this_thread::yield();
      if (job_.load(std::memory_order_acquire) == seen)
        syscall(SYS_futex, reinterpret_cast<uint32_t*>(&job_), FUTEX_WAIT_PRIVATE, seen, nullptr, nullptr, 0);
      seen = job_.load(std::memory_order_acquire);
      for (int lane; (lane = claim()) >= 0;) {
        work_(arg_, lane);
        done_.fetch_add(1, std::memory_order_release);
      }
    }
  }

  void wake() {
    if (stop_.load(std::memory_order_relaxed)) job_.fetch_add(1);
    syscall(SYS_futex, reinterpret_cast<uint32_t*>(&job_), FUTEX_WAKE_PRIVATE, INT_MAX, nullptr, nullptr, 0);
  }

  const int count_;
  std::vector<std::thread> threads_;
  std::atomic<uint32_t> job_{0};
  // Nothing to claim before the first job: the next lane is already past the last. It must not
  // read as negative, or a helper woken for nothing moves it on to lane 0.
  std::atomic<uint64_t> claim_{kLanes};
  std::atomic<int> done_{0};
  std::atomic<bool> stop_{false};
  void (*work_)(void*, int) = nullptr;
  void* arg_ = nullptr;
};
