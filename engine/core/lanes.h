#pragma once

// The work of a block that is done sound by sound can be shared between threads. The engine
// starts none of its own: a host that has them lends them, and without any it all runs on the
// audio thread. Each lane adds into its own buses, which are summed when all have finished.
constexpr int kLanes = 4;

// The lane this thread is working on. The audio thread is always back on lane 0 outside a run.
inline thread_local int tlsLane = 0;

struct Helpers {
  // Lanes to split the sounds into; 1 keeps them all on the audio thread.
  int lanes = 1;
  // Calls work(arg, lane) once for every lane from 0 to lanes - 1, on any threads, the caller's
  // among them, and returns when all have finished. It must take no lock and no memory.
  void (*run)(void* with, void (*work)(void* arg, int lane), void* arg) = nullptr;
  void* with = nullptr;
};
