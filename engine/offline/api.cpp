// What the app calls to shape a take, in a module of its own whose memory can grow to hold it.
#include <cstdlib>
#include "stretch.h"

#define EXPORT __attribute__((used, visibility("default")))

extern "C" {

EXPORT float* sl_alloc(int floats) { return static_cast<float*>(std::malloc(size_t(floats) * sizeof(float))); }
EXPORT void sl_free(float* p) { std::free(p); }

EXPORT int sl_stretch_frames(int frames, double stretch) { return offline::outFrames(frames, stretch); }

EXPORT void sl_stretch(const float* in, int frames, int channels, double stretch, double pitch, double throat,
                       int reverse, int voice, float* out) {
  offline::render(in, frames, channels, {stretch, pitch, throat, reverse != 0, voice != 0}, out);
}
}
