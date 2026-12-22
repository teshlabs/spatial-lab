// C interface to the engine. The browser uses it now and the Android build can use it later.
#include <new>
#include <cstdlib>
#include "../engine.h"

#define SL_EXPORT(name) __attribute__((export_name(#name))) name

namespace {
Engine* engine;
float output[2][kBlock];
}

extern "C" {

void SL_EXPORT(sl_create)() { engine = new Engine(); }
float* SL_EXPORT(sl_alloc)(int floats) { return static_cast<float*>(std::malloc(sizeof(float) * floats)); }
void SL_EXPORT(sl_free)(float* p) { std::free(p); }

void SL_EXPORT(sl_set_filters)(const float* directLeft, const float* directRight,
                               const float* ambientLeft, const float* ambientRight) {
  engine->setFilters(directLeft, directRight, ambientLeft, ambientRight);
}

float* SL_EXPORT(sl_input)(int index, int channel) { return engine->input(index, channel); }
float* SL_EXPORT(sl_output)(int ear) { return output[ear]; }

void SL_EXPORT(sl_set_source)(int index, int channels, float azimuth, float elevation,
                              float distance, float width, float gain, int mode, int lockLevel) {
  if (index < 0 || index >= Engine::kMaxSources) return;
  SourceParams p;
  p.azimuth = azimuth;
  p.elevation = elevation;
  p.distance = distance;
  p.width = width;
  p.gain = gain;
  p.mode = static_cast<Mode>(mode);
  p.lockLevel = lockLevel != 0;
  engine->setSource(index, channels == 2 ? 2 : 1, p);
}

void SL_EXPORT(sl_remove_source)(int index) {
  if (index >= 0 && index < Engine::kMaxSources) engine->removeSource(index);
}

void SL_EXPORT(sl_set_short_filters)(int on) { engine->setShortFilters(on != 0); }
void SL_EXPORT(sl_reset)() { engine->reset(); }
void SL_EXPORT(sl_process)() { engine->process(output[0], output[1]); }

}
