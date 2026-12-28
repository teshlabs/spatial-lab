// C interface to the engine, used by the browser as WebAssembly and by the Android app natively.
#include <new>
#include <cstdlib>
#include "../core/resampler.h"
#include "../effects/generator/generator.h"
#include "../effects/meters/loudness.h"
#include "../effects/meters/delivery.h"
#include "../engine.h"

#ifdef __wasm__
#define SL_EXPORT(name) __attribute__((export_name(#name))) name
#else
#define SL_EXPORT(name) name
#endif

namespace {
// Each thread has its own: the Android app plays with one engine while it renders with others.
thread_local Engine* engine;
thread_local float output[2][kBlock];
thread_local PathPoint pathScratch[Engine::kMaxPathPoints];
thread_local float environmentScratch[Engine::kEnvironment];
thread_local float sendScratch[SpeakerPanner::kChannels];
thread_local float effectScratch[kFxTypes * (2 + kFxParams)];
thread_local float tapScratch[Engine::kTapValues];

// The late part of the room, for the thread that works it out.
struct Late {
  LateRoom room{Engine::kAmbientTaps - Engine::kTailLead};
  float in[kField][LateRoom::kBlockSize];
  float out[2][LateRoom::kBlockSize];
};

struct Converter {
  Resampler resampler;
  std::vector<float> out;
};
}

extern "C" {

void SL_EXPORT(sl_create)() { engine = new Engine(); }
float* SL_EXPORT(sl_alloc)(int floats) { return static_cast<float*>(std::malloc(sizeof(float) * floats)); }
void SL_EXPORT(sl_free)(float* p) { std::free(p); }

void SL_EXPORT(sl_set_filters)(const float* directLeft, const float* directRight,
                               const float* ambientLeft, const float* ambientRight) {
  engine->setFilters(directLeft, directRight, ambientLeft, ambientRight);
}

void SL_EXPORT(sl_set_head)(const float* directions, int count, const int16_t* taps, float scale,
                            const float* field) {
  engine->setHead(directions, count, taps, scale, field);
}
float* SL_EXPORT(sl_environment_params)() { return environmentScratch; }
void SL_EXPORT(sl_listen_to)(int channels, int alone) { engine->listenTo(unsigned(channels), alone != 0); }
void SL_EXPORT(sl_forget_loudness)() { engine->forgetLoudness(); }
void SL_EXPORT(sl_set_listener)(float yaw, float pitch, float roll) { engine->setListener(yaw, pitch, roll); }
void SL_EXPORT(sl_set_live_speakers)(int on) { engine->setLiveSpeakers(on != 0); }
void SL_EXPORT(sl_set_speaker_trim)(int channel, float delayMs, float gainDb, float lowDb, float midDb, float highDb) {
  engine->setSpeakerTrim(channel, {delayMs, gainDb, lowDb, midDb, highDb});
}
void SL_EXPORT(sl_check_speaker)(int channel) { engine->checkSpeaker(channel); }
void SL_EXPORT(sl_set_body)(int index, float facing, float opening, float muffle, int doppler, int near) {
  engine->setBody(index, facing, opening, muffle, doppler != 0, near != 0);
}
void SL_EXPORT(sl_set_room_parts)(int index, float early, float tail) { engine->setRoomParts(index, early, tail); }
void SL_EXPORT(sl_set_environment)(int on) { engine->setEnvironment(on ? environmentScratch : nullptr); }
// 0 is the head filters and 1 the earlier field renderer.
void SL_EXPORT(sl_set_renderer)(int renderer) {
  if (renderer == 0 || renderer == 1) engine->setRenderer(static_cast<Renderer>(renderer));
}
int SL_EXPORT(sl_overflow)() { return engine->overflow(); }

void SL_EXPORT(sl_set_head_taps)(int taps) { engine->setHeadTaps(taps); }
void SL_EXPORT(sl_set_short_tail)(int on) { engine->setShortTail(on != 0); }
void SL_EXPORT(sl_set_late)(int on) { engine->setLate(on != 0); }
const float* SL_EXPORT(sl_room_bus)() { return engine->roomBus(); }
float* SL_EXPORT(sl_late_in)(int ear) { return engine->late(ear); }

// The late room runs in an instance of its own, without an engine. The filters are the same
// four that sl_set_filters takes.
Late* SL_EXPORT(sl_late_new)(const float* directLeft, const float* directRight, const float* ambientLeft,
                             const float* ambientRight) {
  Late* late = new Late();
  const float* direct[2] = {directLeft, directRight};
  const float* ambient[2] = {ambientLeft, ambientRight};
  std::vector<float> tail(Engine::kAmbientTaps);
  for (int ear = 0; ear < 2; ++ear)
    for (int c = 0; c < kField; ++c) {
      Engine::roomTail(direct[ear] + c * Engine::kDirectTaps, ambient[ear] + c * Engine::kAmbientTaps, tail.data());
      late->room.setFilter(0, c, ear, tail.data(), Engine::kAmbientTaps - Engine::kTailLead);
      late->room.setFilter(1, c, ear, tail.data(), Engine::shorten(tail.data()));
    }
  return late;
}
float* SL_EXPORT(sl_late_input)(Late* late) { return &late->in[0][0]; }
float* SL_EXPORT(sl_late_output)(Late* late, int ear) { return late->out[ear]; }
void SL_EXPORT(sl_late_run)(Late* late, int shortTail) {
  late->room.process(shortTail != 0, late->in, late->out[0], late->out[1]);
}
void SL_EXPORT(sl_late_reset)(Late* late) { late->room.reset(); }

float* SL_EXPORT(sl_input)(int index, int channel) { return engine->input(index, channel); }
float* SL_EXPORT(sl_key)(int index, int channel) { return engine->key(index, channel); }
int SL_EXPORT(sl_key_ahead)(int index) { return index < 0 || index >= Engine::kMaxSources ? -1 : engine->keyAhead(index); }
void SL_EXPORT(sl_push_key)(int index) { engine->pushKey(index); }
float* SL_EXPORT(sl_output)(int ear) { return output[ear]; }

void SL_EXPORT(sl_set_source)(int index, int channels, float azimuth, float elevation,
                              float distance, float width, float gain, int mode, int lockLevel,
                              float room) {
  if (index < 0 || index >= Engine::kMaxSources) return;
  SourceParams p;
  p.azimuth = azimuth;
  p.elevation = elevation;
  p.distance = distance;
  p.width = width;
  p.gain = gain;
  p.mode = static_cast<Mode>(mode);
  p.lockLevel = lockLevel != 0;
  p.room = room;
  engine->setSource(index, channels == 2 ? 2 : 1, p);
}

// Fill sl_sends_buffer with a level for each channel of the layout, then call sl_set_sends.
float* SL_EXPORT(sl_sends_buffer)() { return sendScratch; }
void SL_EXPORT(sl_set_sends)(int index, float bass, int count) {
  if (index >= 0 && index < Engine::kMaxSources) engine->setSends(index, bass, sendScratch, count);
}

// Standard mode for a source already set, with its size, snap and zones.
void SL_EXPORT(sl_set_box)(int index, int on, float size, float snap, int zones) {
  if (index >= 0 && index < Engine::kMaxSources) engine->setBox(index, on != 0, size, snap, zones);
}

void SL_EXPORT(sl_remove_source)(int index) {
  if (index >= 0 && index < Engine::kMaxSources) engine->removeSource(index);
}

// Fill sl_path_buffer with t, x, y, z for each point, then call sl_set_path.
float* SL_EXPORT(sl_path_buffer)() { return &pathScratch[0].t; }
void SL_EXPORT(sl_set_path)(int index, int count, int through) {
  if (index >= 0 && index < Engine::kMaxSources) engine->setPath(index, pathScratch, count, through != 0);
}
void SL_EXPORT(sl_set_time)(double seconds) { engine->setTime(seconds); }
void SL_EXPORT(sl_set_layout)(int layout) {
  if (layout >= 0 && layout < int(Layout::Count)) engine->setLayout(static_cast<Layout>(layout));
}

// For exports for loudspeakers: see Engine::Feed. 0 is the two ears as usual.
void SL_EXPORT(sl_set_feed)(int feed) {
  if (feed >= 0 && feed <= int(Engine::Feed::Check)) engine->setFeed(static_cast<Engine::Feed>(feed));
}
void SL_EXPORT(sl_set_bedded)(int index) {
  if (index >= 0 && index < Engine::kMaxSources) engine->setBedded(index);
}
const float* SL_EXPORT(sl_feed)(int channel) {
  return engine->feed(channel >= 0 && channel < speakers::kChannels ? channel : 0);
}
const float* SL_EXPORT(sl_object)(int index, int channel) {
  return engine->object(index >= 0 && index < Engine::kMaxSources ? index : 0, channel == 1 ? 1 : 0);
}
const float* SL_EXPORT(sl_object_place)(int index, int channel) {
  return engine->objectPlace(index >= 0 && index < Engine::kMaxSources ? index : 0, channel == 1 ? 1 : 0);
}

// Samples by which the output trails the song time.
int SL_EXPORT(sl_latency)() { return engine->latency(); }

// How far ahead of the song time to feed a sound, and running its inserts alone over what that
// skips or for freezing it.
int SL_EXPORT(sl_lead)(int index) {
  return index >= 0 && index < Engine::kMaxSources ? engine->lead(index) : 0;
}
void SL_EXPORT(sl_run_inserts)(int index, int count) {
  if (index >= 0 && index < Engine::kMaxSources) engine->runInserts(index, count);
}
// The pitch sung and heard over a phrase of `frames` samples, two numbers every 256, for Oriki's
// roll. `params` are Oriki's numbers.
void SL_EXPORT(sl_tune_curve)(const float* audio, int frames, const float* params, float* out) {
  oriki::curve(audio, frames, params, out);
}
void SL_EXPORT(sl_set_feed_time)(int index, double time) {
  if (index >= 0 && index < Engine::kMaxSources) engine->setFeedTime(index, time);
}

// Fill sl_effects_buffer with, for each effect, its type, whether it is on and its numbers.
float* SL_EXPORT(sl_effects_buffer)() { return effectScratch; }
void SL_EXPORT(sl_set_effects)(int index, int count) {
  if (index < 0 || index >= Engine::kMaxSources) return;
  FxSlot slots[kFxTypes];
  count = count < 0 ? 0 : count > kFxTypes ? kFxTypes : count;
  for (int i = 0; i < count; ++i) {
    const float* in = effectScratch + i * (2 + kFxParams);
    slots[i].type = int(in[0]);
    slots[i].on = in[1] != 0;
    for (int k = 0; k < kFxParams; ++k) slots[i].p[k] = in[2 + k];
  }
  engine->setEffects(index, slots, count);
}
// While a band is held: only what it hears.
void SL_EXPORT(sl_contour_listen)(int index, int band) {
  if (index >= 0 && index < Engine::kMaxSources) engine->listen(index, band);
}
// Which sound's Contour is on screen, -1 for none, and the last of what went in and came out.
void SL_EXPORT(sl_contour_tap)(int index) { engine->setTap(index); }
float* SL_EXPORT(sl_contour_read)() {
  engine->readTap(tapScratch);
  return tapScratch;
}
// Three numbers for the meter on a sound's plugin face (see EffectChain::readMeter).
float* SL_EXPORT(sl_read_meter)(int index, int type) {
  static float values[3];
  engine->readMeter(index, type, values);
  return values;
}
void SL_EXPORT(sl_set_reverb)(float seconds, float damping, float predelayMs) {
  engine->setReverb(seconds, damping, predelayMs);
}
// A Harmattan return: fill sl_space_params() with its numbers, then set it.
float* SL_EXPORT(sl_space_params)() {
  static float params[harmattan::kParams];
  return params;
}
void SL_EXPORT(sl_set_space)(int slot, float gain) { engine->setSpace(slot, sl_space_params(), gain); }
void SL_EXPORT(sl_remove_space)(int slot) { engine->removeSpace(slot); }
// A loaded room is given in parts: sl_room_begin says how many, and each part's samples are put
// in the staging memory, channels 1024 floats apart, before it is taken. No frames drops it.
int SL_EXPORT(sl_room_begin)(int space, int frames, int channels) { return engine->room(space).begin(frames, channels); }
int SL_EXPORT(sl_room_part_start)(int space, int part) { return engine->room(space).partStart(part); }
float* SL_EXPORT(sl_room_staging)(int space) { return engine->room(space).staging(); }
void SL_EXPORT(sl_room_take)(int space, int part) { engine->room(space).take(part); }
void SL_EXPORT(sl_set_master)(float pushDb, float ceilingDb, float releaseMs, float lookMs, float punch,
                              float widthKept, int style, int on, float width, float lowsDb, float airDb) {
  Engine::Master m;
  m.limit = {pushDb, ceilingDb, releaseMs, lookMs, punch, widthKept, style, on != 0};
  m.width = width;
  m.lowsDb = lowsDb;
  m.airDb = airDb;
  engine->setMaster(m);
}
const float* SL_EXPORT(sl_take_readings)() {
  static float readings[Engine::kReadings];
  engine->takeReadings(readings);
  return readings;
}
void SL_EXPORT(sl_set_high_quality)(int on) { engine->setHighQuality(on != 0); }
float SL_EXPORT(sl_momentary_lufs)() { return engine->momentaryLufs(); }
float SL_EXPORT(sl_take_true_peak)() { return engine->takeTruePeak(); }
const float* SL_EXPORT(sl_take_levels)() {
  static float levels[Engine::kLevels];
  engine->takeLevels(levels);
  return levels;
}
void SL_EXPORT(sl_generate)(int kind, float* out, int n, float level) {
  generate(static_cast<Signal>(kind), out, n, level);
}
void SL_EXPORT(sl_set_short_filters)(int on) { engine->setShortFilters(on != 0); }
void SL_EXPORT(sl_reset)() { engine->reset(); }
void SL_EXPORT(sl_process)() { engine->process(output[0], output[1]); }

// Loudness of what the engine puts out, block by block.
LoudnessMeter* SL_EXPORT(sl_meter_new)() { return new LoudnessMeter(); }
void SL_EXPORT(sl_meter_delete)(LoudnessMeter* m) { delete m; }
void SL_EXPORT(sl_meter_add_output)(LoudnessMeter* m) { m->push(output[0], output[1], kBlock); }
void SL_EXPORT(sl_meter_restart)(LoudnessMeter* m) { m->restart(); }
double SL_EXPORT(sl_meter_lufs)(LoudnessMeter* m) { return m->integrated(); }

DeliveryMeter* SL_EXPORT(sl_check_new)() { return new DeliveryMeter(); }
void SL_EXPORT(sl_check_delete)(DeliveryMeter* m) { delete m; }
// The last block: of the two output channels, or of a 5.1 feed.
void SL_EXPORT(sl_check_add)(DeliveryMeter* m, int surround) {
  const float* channels[6] = {output[0], output[1]};
  if (surround)
    for (int c = 0; c < 6; ++c) channels[c] = engine->feed(c);
  m->push(channels, surround ? 6 : 2, kBlock);
}
double SL_EXPORT(sl_check_lufs)(DeliveryMeter* m) { return m->loudness(); }
double SL_EXPORT(sl_check_peak)(DeliveryMeter* m) { return m->peak(); }
double SL_EXPORT(sl_check_take)(DeliveryMeter* m) { return m->takePeak(); }

// Rate conversion for import, one per channel. push and finish return how many samples
// are waiting at sl_resampler_output.
Converter* SL_EXPORT(sl_resampler_new)(int inRate) { return new Converter{Resampler(inRate, 48000), {}}; }
void SL_EXPORT(sl_resampler_delete)(Converter* c) { delete c; }
float* SL_EXPORT(sl_resampler_output)(Converter* c) { return c->out.data(); }
int SL_EXPORT(sl_resampler_push)(Converter* c, const float* in, int n) {
  c->out.clear();
  c->resampler.process(in, n, c->out);
  return int(c->out.size());
}
int SL_EXPORT(sl_resampler_finish)(Converter* c) {
  c->out.clear();
  c->resampler.finish(c->out);
  return int(c->out.size());
}

}
