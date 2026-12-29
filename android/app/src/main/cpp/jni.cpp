// The stream to the headphones, by Oboe, and the calls Java makes on the host.
#include <sys/resource.h>
#include <utility>
#include <jni.h>
#include <oboe/Oboe.h>
#include <algorithm>
#include <atomic>
#include <cstdio>
#include <unistd.h>
#include <map>
#include <memory>
#include <mutex>
#include <deque>
#include <dlfcn.h>
#include <string>
#include <thread>
#include <vector>
#include "../../../../../engine/native/host.h"
#include "../../../../../engine/native/ahead.h"
#include "../../../../../engine/native/flac.h"
#include "../../../../../engine/native/importer.h"
#include "../../../../../engine/native/render.h"

namespace {

std::string number(double v) {
  // JSON has no infinities.
  if (!(v > -1e30 && v < 1e30)) v = -200;
  char out[32];
  std::snprintf(out, sizeof out, "%.6g", v);
  return out;
}

// Android's way of being told the deadline the mixing thread works to, so that it gives it a fast
// enough core. There from Android 13; on older phones nothing is said.
class Deadline {
 public:
  // From the thread that is to be hinted.
  void begin() {
    void* library = dlopen("libandroid.so", RTLD_NOW);
    if (!library) return;
    const auto manager = reinterpret_cast<void* (*)()>(dlsym(library, "APerformanceHint_getManager"));
    const auto create = reinterpret_cast<void* (*)(void*, const int32_t*, size_t, int64_t)>(dlsym(library, "APerformanceHint_createSession"));
    report_ = reinterpret_cast<int (*)(void*, int64_t)>(dlsym(library, "APerformanceHint_reportActualWorkDuration"));
    const int32_t thread = gettid();
    if (manager && create && report_) session_ = create(manager(), &thread, 1, kBlocks * kBlockNanos);
  }

  // One block took this long.
  void took(double seconds) {
    if (!session_) return;
    spent_ += int64_t(seconds * 1e9);
    if (++blocks_ < kBlocks) return;
    report_(session_, std::max<int64_t>(1, spent_));
    spent_ = 0, blocks_ = 0;
  }

 private:
  static constexpr int kBlocks = 4;
  static constexpr int64_t kBlockNanos = 128 * 1000000000LL / 48000;
  void* session_ = nullptr;
  int (*report_)(void*, int64_t) = nullptr;
  int64_t spent_ = 0;
  int blocks_ = 0;
};

class Output : public oboe::AudioStreamDataCallback, public oboe::AudioStreamErrorCallback {
 public:
  explicit Output(native::Host& host)
      : host_(host), ahead_(host, [this](double seconds) { deadline_.took(seconds); }, [this] { deadline_.begin(); }) {}

  // The report to show now: the meters as they were when what is being heard was mixed, and the
  // place in the song of the sample being handed to the device.
  native::Report report() {
    const native::Report now = host_.report();
    const int64_t late = int64_t(latency() * 48000);
    std::lock_guard<std::mutex> lock(lock_);
    if (!stream_ || !wanted_) {
      meters_.clear();
      return now;
    }
    meters_.push_back({ahead_.written(), now});
    const int64_t due = ahead_.handed() - late;
    while (meters_.size() > 1 && meters_[1].first <= due) {
      // A peak passed over is still a peak.
      native::Report& next = meters_[1].second;
      next.truePeak = std::max(next.truePeak, meters_[0].second.truePeak);
      for (int e = 0; e < 2; ++e) next.ears[e] = std::max(next.ears[e], meters_[0].second.ears[e]);
      meters_.pop_front();
    }
    native::Report out = meters_.front().second;
    meters_.front().second.truePeak = 0;
    meters_.front().second.ears[0] = meters_.front().second.ears[1] = 0;
    out.playing = now.playing;
    out.waiting = now.waiting;
    out.stalls = now.stalls;
    out.frame = now.playing ? ahead_.heard() : now.frame;
    return out;
  }

  // Plays on the device of this id with this many channels, or on the phone's own choice when
  // the id is 0. Returns how many channels the stream has.
  int output(int device, int channels) {
    std::lock_guard<std::mutex> lock(lock_);
    device_ = device;
    channels_ = std::max(2, std::min(channels, native::kOutputs));
    const bool was = wanted_;
    if (stream_) stream_->close();
    stream_.reset();
    ahead_.run(false);
    open();
    if (was && stream_) {
      ahead_.run(true);
      stream_->requestStart();
    }
    return stream_ ? stream_->getChannelCount() : 0;
  }

  void start() {
    std::lock_guard<std::mutex> lock(lock_);
    wanted_ = true;
    if (!stream_) open();
    if (stream_) {
      ahead_.run(true);
      stream_->requestStart();
    }
  }

  void stop() {
    std::lock_guard<std::mutex> lock(lock_);
    wanted_ = false;
    ahead_.run(false);
    if (stream_) stream_->requestPause();
  }

  void close() {
    std::lock_guard<std::mutex> lock(lock_);
    wanted_ = false;
    ahead_.run(false);
    if (stream_) stream_->close();
    stream_.reset();
  }

  // Seconds between a sample being written and being heard.
  double latency() {
    std::lock_guard<std::mutex> lock(lock_);
    if (!stream_) return 0;
    const auto result = stream_->calculateLatencyMillis();
    return result ? result.value() / 1000 : 0;
  }

  oboe::DataCallbackResult onAudioReady(oboe::AudioStream*, void* data, int32_t frames) override {
    auto* out = static_cast<float*>(data);
    const int channels = playing_;
    float block[native::kOutputs][64];
    float* each[native::kOutputs];
    for (int c = 0; c < native::kOutputs; ++c) each[c] = block[c];
    for (int32_t done = 0; done < frames;) {
      const int n = std::min<int32_t>(64, frames - done);
      ahead_.read(each, channels, n);
      for (int i = 0; i < n; ++i)
        for (int c = 0; c < channels; ++c) *out++ = block[c][i];
      done += n;
    }
    return oboe::DataCallbackResult::Continue;
  }

  // Times the sound has actually broken: the device ran dry, or the mix was not ready for it.
  long long drops() {
    std::lock_guard<std::mutex> lock(lock_);
    long long late = 0;
    if (stream_) {
      const auto counted = stream_->getXRunCount();
      if (counted) late = counted.value();
    }
    return late + ahead_.gaps();
  }

  // What the phone gave the stream and how often it has run dry, for the phone check.
  std::string describe() {
    const native::Report r = host_.report();
    const std::string engine = ",\"playing\":" + std::to_string(int(r.playing)) + ",\"waiting\":" + std::to_string(int(r.waiting)) +
                               ",\"stalls\":" + std::to_string(int(r.stalls)) + ",\"frame\":" + number(r.frame) +
                               ",\"heard\":" + number(ahead_.heard()) + ",\"changes\":" + std::to_string(host_.changes()) +
                               ",\"peak\":" + number(r.truePeak);
    const std::string audio = ",\"audioBytes\":" + std::to_string(host_.audioBytes());
    std::lock_guard<std::mutex> lock(lock_);
    if (!stream_) return "{\"open\":false" + audio + "}";
    const auto late = stream_->getXRunCount();
    return "{\"open\":true" + engine + ",\"xruns\":" + number(late ? late.value() : -1) + ",\"mixGaps\":" + std::to_string(ahead_.gaps()) +
           ",\"mixed\":" + std::to_string(ahead_.written()) + ",\"handed\":" + std::to_string(ahead_.handed()) +
           ",\"state\":" + std::to_string(int(stream_->getState())) +
           ",\"bufferFrames\":" + number(stream_->getBufferSizeInFrames()) +
           ",\"burstFrames\":" + number(stream_->getFramesPerBurst()) +
           ",\"capacityFrames\":" + number(stream_->getBufferCapacityInFrames()) +
           ",\"rate\":" + number(stream_->getSampleRate()) +
           ",\"lowLatency\":" + (stream_->getPerformanceMode() == oboe::PerformanceMode::LowLatency ? "true" : "false") + audio + "}";
  }

  // Earphones plugged in or the like: the stream is opened again on whatever there is now.
  void onErrorAfterClose(oboe::AudioStream*, oboe::Result) override {
    std::lock_guard<std::mutex> lock(lock_);
    stream_.reset();
    device_ = 0;
    channels_ = 2;
    if (!wanted_) return;
    open();
    if (stream_) stream_->requestStart();
  }

 private:
  void open() {
    oboe::AudioStreamBuilder builder;
    builder.setDirection(oboe::Direction::Output)
        ->setFormat(oboe::AudioFormat::Float)
        ->setChannelCount(channels_)
        ->setDeviceId(device_ ? device_ : oboe::kUnspecified)
        ->setSampleRate(48000)
        ->setSampleRateConversionQuality(oboe::SampleRateConversionQuality::High)
        ->setPerformanceMode(oboe::PerformanceMode::LowLatency)
        ->setSharingMode(oboe::SharingMode::Shared)
        ->setUsage(oboe::Usage::Media)
        ->setContentType(oboe::ContentType::Music)
        ->setDataCallback(this)
        ->setErrorCallback(this);
    if (builder.openStream(stream_) != oboe::Result::OK) {
      stream_.reset();
      return;
    }
    playing_ = stream_->getChannelCount();
    ahead_.setChannels(playing_);
    // A few bursts in hand, against the screen's work getting in the way.
    // The mixing is done ahead (ahead.h), so this has only to cover the copy.
    stream_->setBufferSizeInFrames(std::max(4 * stream_->getFramesPerBurst(), 1024));
  }

  native::Host& host_;
  Deadline deadline_;
  Ahead<native::Host> ahead_;
  std::deque<std::pair<int64_t, native::Report>> meters_;
  std::mutex lock_;
  std::shared_ptr<oboe::AudioStream> stream_;
  bool wanted_ = false;
  int device_ = 0, channels_ = 2;
  std::atomic<int> playing_{2};
};

std::unique_ptr<native::Host> host;
std::shared_ptr<Output> output;

std::string text(JNIEnv* env, jstring s) {
  const char* chars = env->GetStringUTFChars(s, nullptr);
  const std::string out = chars ? chars : "";
  if (chars) env->ReleaseStringUTFChars(s, chars);
  return out;
}

template <typename T>
std::string list(const T* v, int n) {
  std::string out = "[";
  for (int i = 0; i < n; ++i) out += (i ? "," : "") + number(v[i]);
  return out + "]";
}

jbyteArray bytes(JNIEnv* env, const float* v, size_t n) {
  jbyteArray out = env->NewByteArray(jsize(n * sizeof(float)));
  env->SetByteArrayRegion(out, 0, jsize(n * sizeof(float)), reinterpret_cast<const jbyte*>(v));
  return out;
}

// One file being imported, from the call that opens it to the one that closes it.
struct Import {
  explicit Import(const std::string& base) : writer(base), base(base) {}
  import::Writer writer;
  std::string base;
  std::atomic<float> done{0};
};

Import* held(jlong handle) { return reinterpret_cast<Import*>(handle); }

// Ends an import: the waveform's blocks go beside the recording, and Java hears what was made.
std::string finished(Import& it) {
  const import::Result r = it.writer.finish();
  std::FILE* peaks = std::fopen((it.base + ".u8").c_str(), "wb");
  if (peaks) {
    std::fwrite(r.peaks.data(), 1, r.peaks.size(), peaks);
    std::fclose(peaks);
  }
  return "{\"channels\":" + std::to_string(r.channels) + ",\"frames\":" + std::to_string(r.frames) + ",\"ext\":\"" +
         (stored::extension(r.kind) + 1) + "\"}";
}

// Records arrive from Java in pieces (device.ts) and are read once whole.
void append(JNIEnv* env, jbyteArray piece, std::vector<uint8_t>& to) {
  const jsize n = env->GetArrayLength(piece);
  const size_t at = to.size();
  to.resize(at + static_cast<size_t>(n));
  env->GetByteArrayRegion(piece, 0, n, reinterpret_cast<jbyte*>(to.data() + at));
}
std::vector<uint8_t> pieces;   // the speaker's; only the page's thread sends

// A render away from the speaker, on a thread and an engine of its own.
struct Rendering {
  std::unique_ptr<native::Host> host;
  std::thread thread;
  std::atomic<float> done{0};
  std::atomic<bool> cancel{false}, over{false};
  std::string path, result;   // result is the thread's until `over`
  std::vector<uint8_t> pieces;
  std::unique_ptr<render::Surround> surround;   // a pass for speakers or of objects, or a two-channel render

  ~Rendering() {
    cancel = true;
    if (thread.joinable()) thread.join();
  }

  void run(long long frames) {
    setpriority(PRIO_PROCESS, 0, 0);
    // A new file and not the old one emptied: a save may still be reading the last render.
    if (!path.empty()) std::remove(path.c_str());
    std::FILE* file = path.empty() ? nullptr : std::fopen(path.c_str(), "wb");
    try {
      if (!path.empty() && !file) throw std::runtime_error("the file could not be made");
      std::string found;
      if (surround) {
        found = render::surround(*host, frames, *surround, file, done, cancel);
      } else {
        const render::Report r = render::stereo(*host, frames, file, done, cancel);
        found = "\"lufs\":" + number(r.lufs) + ",\"peak\":" + number(r.peak);
      }
      if (file && std::fclose(std::exchange(file, nullptr))) throw std::runtime_error("the phone has no room left");
      result = "{\"done\":1," + found + "}";
    } catch (const std::exception& e) {
      if (file) std::fclose(file);
      if (!path.empty()) std::remove(path.c_str());
      result = std::string("{\"done\":1,\"failed\":\"") + e.what() + "\"}";
    }
    host.reset();   // the song's audio and the engine are not held until the page asks
    over = true;
  }
};

// The page knows each render by a small number of its own, never by its address. A number
// crosses into the page as a double, and an address does not survive that: Android marks the
// top bits of the ones it hands out on Arm phones, which rounds the rest away.
std::mutex renderingLock;
std::map<jlong, std::unique_ptr<Rendering>> renderings;
jlong lastRendering = 0;

Rendering* rendering(jlong handle) {
  std::lock_guard<std::mutex> lock(renderingLock);
  const auto found = renderings.find(handle);
  return found == renderings.end() ? nullptr : found->second.get();
}

}  // namespace

#define NATIVE(type, name) extern "C" JNIEXPORT type JNICALL Java_com_teshlabs_spatiallab_Native_##name

NATIVE(void, create)(JNIEnv* env, jclass, jstring audio, jstring imported) {
  if (host) return;
  host = std::make_unique<native::Host>(text(env, audio), text(env, imported));
  output = std::make_shared<Output>(*host);
}

NATIVE(void, send)(JNIEnv* env, jclass, jbyteArray records, jboolean more) {
  append(env, records, pieces);
  if (more) return;
  if (host) host->send(pieces.data(), pieces.size());
  std::vector<uint8_t>().swap(pieces);
}

NATIVE(jstring, poll)(JNIEnv* env, jclass) {
  if (!host) return env->NewStringUTF("");
  const native::Report r = output ? output->report() : host->report();
  const std::string out = "{\"frame\":" + number(r.frame) + ",\"playing\":" + (r.playing ? "true" : "false") +
                          ",\"waiting\":" + (r.waiting ? "true" : "false") + ",\"stalls\":" + std::to_string(r.stalls) +
                          ",\"overflow\":" + std::to_string(r.overflow) + ",\"lufs\":" + number(r.lufs) +
                          ",\"truePeak\":" + number(r.truePeak) + ",\"ears\":" + list(r.ears, 2) +
                          ",\"levels\":" + list(r.levels, native::kLevels) +
                          ",\"readings\":" + list(r.readings, native::kReadings) + ",\"load\":" + number(r.load) +
                          ",\"slow\":" + number(r.slow) + ",\"windows\":" + std::to_string(r.windows) +
                          ",\"drops\":" + std::to_string(output ? output->drops() : 0) + "}";
  return env->NewStringUTF(out.c_str());
}

NATIVE(jbyteArray, recent)(JNIEnv* env, jclass) {
  std::vector<float> samples(native::kSpectrum);
  host->recent(samples.data());
  return bytes(env, samples.data() + native::kSpectrum / 2, native::kSpectrum / 2);
}

NATIVE(jstring, drawn)(JNIEnv* env, jclass) {
  static const char* kTypes[] = {"eq", "cut", "compressor", "saturator", "delay", "reverb", "contour", "danfo", "lagoon", "harmattan", "giveway", "mainland", "suya", "palmwine", "gangan", "owambe", "keke", "festac", "goslow", "oriki"};
  std::vector<float> values;
  int index = -1, type = 0;
  if (!host->drawn(values, index, type) || type < 0 || type >= 20) return env->NewStringUTF("");
  const int n = std::string(kTypes[type]) == "contour" ? int(values.size()) : 3;
  const std::string out = "{\"index\":" + std::to_string(index) + ",\"type\":\"" + kTypes[type] +
                          "\",\"values\":" + list(values.data(), n) + "}";
  return env->NewStringUTF(out.c_str());
}

NATIVE(void, start)(JNIEnv*, jclass) {
  if (output) output->start();
}

NATIVE(void, stop)(JNIEnv*, jclass) {
  if (output) output->stop();
}

NATIVE(jdouble, latency)(JNIEnv*, jclass) { return output ? output->latency() : 0; }

// For the test in CI: closes the stream and the playing host, then plays `records` through a new
// host with no device and returns the two ears, interleaved. The engine inside is one for the
// whole process, so the two cannot exist at once.
NATIVE(jfloatArray, offline)(JNIEnv* env, jclass, jstring audio, jbyteArray records, jint frames) {
  if (output) output->close();
  output.reset();
  host.reset();
  native::Host offline(text(env, audio));
  const jsize n = env->GetArrayLength(records);
  std::vector<uint8_t> data(static_cast<size_t>(n));
  env->GetByteArrayRegion(records, 0, n, reinterpret_cast<jbyte*>(data.data()));
  offline.send(data.data(), data.size());
  std::vector<float> out(size_t(frames) * 2);
  float left[native::kBlock], right[native::kBlock];
  for (int at = 0; at < frames; at += native::kBlock) {
    offline.waitForAudio();
    offline.render(left, right, native::kBlock);
    for (int i = 0; i < native::kBlock && at + i < frames; ++i) {
      out[size_t(2 * (at + i))] = left[i];
      out[size_t(2 * (at + i) + 1)] = right[i];
    }
  }
  jfloatArray result = env->NewFloatArray(jsize(out.size()));
  env->SetFloatArrayRegion(result, 0, jsize(out.size()), out.data());
  return result;
}

NATIVE(jint, output)(JNIEnv*, jclass, jint device, jint channels) {
  return output ? output->output(device, channels) : 0;
}

NATIVE(jstring, stream)(JNIEnv* env, jclass) {
  return env->NewStringUTF(output ? output->describe().c_str() : "{\"open\":false}");
}

// Rendering: new, any number of sends, start, poll until done, close. Closing gives up a render
// that is still going.

NATIVE(jlong, renderNew)(JNIEnv* env, jclass, jstring audio, jstring imported) {
  auto it = std::make_unique<Rendering>();
  it->host = std::make_unique<native::Host>(text(env, audio), text(env, imported));
  it->host->offline();
  std::lock_guard<std::mutex> lock(renderingLock);
  renderings.emplace(++lastRendering, std::move(it));
  return lastRendering;
}

NATIVE(void, renderSend)(JNIEnv* env, jclass, jlong handle, jbyteArray records, jboolean more) {
  Rendering* found = rendering(handle);
  if (!found) return;
  Rendering& it = *found;
  append(env, records, it.pieces);
  if (more) return;
  if (it.host) it.host->send(it.pieces.data(), it.pieces.size());
  std::vector<uint8_t>().swap(it.pieces);
}

// Renders the song, `frames` long, to a WAV at `path`, or with '' only measures it.
NATIVE(void, renderStart)(JNIEnv* env, jclass, jlong handle, jlong frames, jstring path) {
  Rendering* found = rendering(handle);
  if (!found) return;
  Rendering& it = *found;
  if (it.thread.joinable() || !it.host) return;
  it.path = text(env, path);
  it.thread = std::thread([&it, frames] { it.run(frames); });
}

// A pass for speakers or of objects (render.h): `spec` says which, `head` and `tail` are the ends
// of the file a writing pass makes at `path`.
NATIVE(jboolean, renderSurround)(JNIEnv* env, jclass, jlong handle, jlong frames, jstring spec, jdouble gain,
                                 jbyteArray head, jbyteArray tail, jstring path) {
  Rendering* found = rendering(handle);
  if (!found) return JNI_FALSE;
  Rendering& it = *found;
  if (it.thread.joinable() || !it.host) return JNI_FALSE;
  auto pass = std::make_unique<render::Surround>();
  if (!render::parse(text(env, spec), *pass)) return JNI_FALSE;
  pass->gain = gain;
  for (const auto& [from, to] : {std::pair(head, &pass->head), std::pair(tail, &pass->tail)}) {
    to->resize(size_t(env->GetArrayLength(from)));
    env->GetByteArrayRegion(from, 0, jsize(to->size()), reinterpret_cast<jbyte*>(to->data()));
  }
  it.surround = std::move(pass);
  it.path = text(env, path);
  it.thread = std::thread([&it, frames] { it.run(frames); });
  return JNI_TRUE;
}

NATIVE(jstring, renderPoll)(JNIEnv* env, jclass, jlong handle) {
  Rendering* found = rendering(handle);
  if (!found) return env->NewStringUTF("{\"done\":1,\"failed\":\"the render is gone\"}");
  Rendering& it = *found;
  if (it.over) return env->NewStringUTF(it.result.c_str());
  const std::string out = "{\"done\":" + number(std::min(0.999f, it.done.load())) + "}";
  return env->NewStringUTF(out.c_str());
}

NATIVE(void, renderClose)(JNIEnv*, jclass, jlong handle) {
  std::unique_ptr<Rendering> closing;   // ends its thread outside the lock
  std::lock_guard<std::mutex> lock(renderingLock);
  const auto found = renderings.find(handle);
  if (found == renderings.end()) return;
  closing = std::move(found->second);
  renderings.erase(found);
}

// Importing. Each handle is used by one thread at a time, but for its progress.

NATIVE(jlong, importOpen)(JNIEnv* env, jclass, jstring base) { return reinterpret_cast<jlong>(new Import(text(env, base))); }

NATIVE(void, importClose)(JNIEnv*, jclass, jlong handle) { delete held(handle); }

NATIVE(jfloat, importProgress)(JNIEnv*, jclass, jlong handle) { return held(handle)->done.load(); }

// A whole WAV or FLAC from an open file, which stays the caller's. Answers with JSON, or the reason in words.
NATIVE(jstring, importFile)(JNIEnv* env, jclass, jlong handle, jint fd, jboolean flac) {
  Import& it = *held(handle);
  std::FILE* file = fdopen(dup(fd), "rb");
  std::string out;
  try {
    if (!file) throw import::Failed("the file could not be read");
    const auto told = [&it](float done) { it.done = done; };
    if (flac)
      import::readFlac(file, it.writer, told);
    else
      import::readWav(file, it.writer, told);
    out = finished(it);
  } catch (const std::exception& e) {
    out = e.what();
  }
  if (file) std::fclose(file);
  return env->NewStringUTF(out.c_str());
}

// Samples from one of Android's decoders: begin, any number of pushes, finish. Each answers ''
// or the reason it failed, finish with JSON when it did not.
NATIVE(jstring, importBegin)(JNIEnv* env, jclass, jlong handle, jint rate, jint channels, jint bits) {
  try {
    held(handle)->writer.begin(rate, channels, bits > 16 ? stored::Kind::kPacked : stored::Kind::kShort);
  } catch (const std::exception& e) {
    return env->NewStringUTF(e.what());
  }
  return env->NewStringUTF("");
}

NATIVE(jstring, importPush)(JNIEnv* env, jclass, jlong handle, jfloatArray samples, jint frames) {
  float* p = env->GetFloatArrayElements(samples, nullptr);
  std::string error;
  try {
    held(handle)->writer.push(p, frames);
  } catch (const std::exception& e) {
    error = e.what();
  }
  env->ReleaseFloatArrayElements(samples, p, JNI_ABORT);
  return env->NewStringUTF(error.c_str());
}

NATIVE(jstring, importFinish)(JNIEnv* env, jclass, jlong handle) {
  std::string out;
  try {
    out = finished(*held(handle));
  } catch (const std::exception& e) {
    out = e.what();
  }
  return env->NewStringUTF(out.c_str());
}

// Part of an imported recording as the page reads recordings: float, from byte `from` to `to` of
// that form, both multiples of four.
NATIVE(jbyteArray, readStored)(JNIEnv* env, jclass, jstring path, jlong from, jlong to) {
  const std::string name = text(env, path);
  const auto ends = [&name](const char* e) { return name.size() > 4 && !name.compare(name.size() - 4, 4, e); };
  const stored::Kind kind = ends(".s16") ? stored::Kind::kShort : ends(".s24") ? stored::Kind::kPacked : stored::Kind::kFloat;
  const size_t width = size_t(stored::width(kind)), first = size_t(from) / 4;
  std::vector<float> out(size_t(std::max<jlong>(0, to - from)) / 4);
  std::vector<uint8_t> raw(out.size() * width);
  size_t got = 0;
  if (std::FILE* file = std::fopen(name.c_str(), "rb")) {
    if (!fseeko(file, off_t(first * width), SEEK_SET)) got = std::fread(raw.data(), width, out.size(), file);
    std::fclose(file);
  }
  stored::get(kind, raw.data(), out.data(), got);
  return bytes(env, out.data(), got);
}
