// WjASM runtime extension (nativelib/jvm/link.sh EXTENSIONS=android.inc this file, in that order): Android's libOpenSLES
// for arm64 libraries that WjASM translates. Compiled into WjASM's rt/ecv_rt.cpp, after android.inc, whose JNI helpers it uses.
//
// motu's packages/android/ndk/opensles.c for the guest: an engine, an output mix, and audio players fed by a buffer queue,
// each player a stream of that folder's audio.c (linked in as a C object: ../test/site.sh), so an AudioTrack of the app's own
// Android, through dev.motu.android.Ndk. Android's rules and refusals are opensles.c's; what differs is only the layout.
// The guest is LP64: an interface is the address of an 8-byte word holding its table's address, and a table is 8-byte
// entries, each a thunk of the runtime. Arguments that are guest structures (data sources, interface ID arrays) are read as
// the guest laid them out.
//
// In a browser page each stream's PCM is played by the page instead (audio.c's motu_audio_sink: the renderer there has no sound
// device), through an AudioWorklet that reads it from this memory (see "the page's speaker"). The AudioTrack is still made and
// told to play, pause and stop, but is not written to: in a page nothing listens to it, and its Java side held the stream's
// thread at each collection of the JVM, longer than the buffer lasts (measured: an underrun after each). The page's AudioContext starts
// as the browser allows: at once, or at the first touch or key.
extern "C" {
#include "../../../android/ndk/audio.h"
}
#include <cmath>
#ifdef __EMSCRIPTEN__
#include <emscripten/threading.h>
#endif

// ---- what audio.c needs of motu's NDK, from android.inc's
extern "C" JNIEnv *motu_env(void) { return android_env(); }
extern "C" jclass motu_ndk(void) { return ndk_class; }
extern "C" jmethodID motu_static(JNIEnv *env, const char *name, const char *sig) { return ndk_method(env, name, sig); }
extern "C" int motu_failed(JNIEnv *env) { return java_failed(env); }
extern "C" int motu_log(int prio, const char *tag, const char *text) {
  say_line(prio, (std::string(tag) + ": " + text).c_str());
  return 1;
}

#ifdef __EMSCRIPTEN__
// The page's speaker. Each stream gets a ring of float samples in this memory (shared with the page), written here on the
// stream's own thread as audio.c hands its PCM over, and an AudioWorklet that reads it at the hardware's pace: nothing
// passes through the page's main thread but the setting up. The worklet waits for 100 ms of sound before it starts, and
// again after it ran dry (an underrun, counted); more than 300 ms waiting is skipped down to 100 ms, so the sound stays that
// close to the program. 100 ms: what the stream's thread may be held up by (each chunk also goes to the app's AudioTrack,
// through JNI, which waits out the JVM's collections). audio.c keeps time by the system's clock and the page plays by its
// sound device's, which drift apart: the worklet plays up to 0.5% faster or slower (by linear interpolation) to hold its
// 100 ms. Every 5 s the page logs what it played ("[audio] ..."), for a check to read.
struct PageRing {
  std::atomic<uint32_t> write, read;  // frames, wrapping
  uint32_t capacity, channels;
  float samples[];
};
EM_JS(void, sles_page_open, (PageRing *ring, int rate), {
  var A = globalThis.__ecvAudio = globalThis.__ecvAudio || {contexts : {}, played : 0, under : 0, peak : 0, streams : 0};
  var Ctx = globalThis.AudioContext || globalThis.webkitAudioContext;
  if (!Ctx || typeof AudioWorkletNode === 'undefined') return;
  var c = A.contexts[rate];
  if (!c) {
    var code = "class R extends AudioWorkletProcessor {" +
      "constructor(o) { super(); var d = o.processorOptions; this.h = new Uint32Array(d.buffer, d.ring, 2);" +
      "  this.c = d.channels; this.n = d.capacity; this.f = new Float32Array(d.buffer, d.ring + 16, d.capacity * d.channels);" +
      "  this.waiting = true; this.pos = 0; this.played = 0; this.under = 0; this.peak = 0; this.t = 0; }" +
      "process(i, o) { var out = o[0], n = out[0].length, w = Atomics.load(this.h, 0), r = Atomics.load(this.h, 1), have = (w - r) >>> 0;" +
      "  var target = sampleRate * 0.1;" +
      "  if (have > 3 * target) { r = (w - Math.round(target)) >>> 0; have = (w - r) >>> 0; this.pos = 0; }" +
      "  if (this.waiting && have < target) return true;" +
      "  this.waiting = false;" +
      "  var step = 1 + Math.max(-0.005, Math.min(0.005, (have - target) / target * 0.02)), need = Math.ceil(this.pos + n * step) + 1;" +
      "  if (have < need) { this.under++; this.waiting = true; this.pos = 0; for (var c0 = 0; c0 < out.length; c0++) out[c0].fill(0); return true; }" +
      "  var pos = this.pos;" +
      "  for (var k = 0; k < n; k++, pos += step) { var j = Math.floor(pos), t = pos - j, a = ((r + j) % this.n) * this.c, b = ((r + j + 1) % this.n) * this.c;" +
      "    for (var ch = 0; ch < out.length; ch++) { var cc = Math.min(ch, this.c - 1), x = this.f[a + cc] + (this.f[b + cc] - this.f[a + cc]) * t;" +
      "      out[ch][k] = x; if (x > this.peak) this.peak = x; } }" +
      "  var used = Math.floor(pos); this.pos = pos - used;" +
      "  Atomics.store(this.h, 1, (r + used) >>> 0); this.played += n;" +
      "  if ((this.t += n) >= sampleRate) { this.t = 0; this.port.postMessage([this.played, this.under, this.peak]); }" +
      "  return true; } }" +
      "registerProcessor('ecv-ring', R);";
    var ctx = new Ctx({latencyHint : 'interactive', sampleRate : rate});
    c = A.contexts[rate] = {ctx : ctx, ready : ctx.audioWorklet.addModule(URL.createObjectURL(new Blob([code], {type : 'text/javascript'})))};
    var wake = function() { if (ctx.state !== 'running') ctx.resume(); };
    ['pointerdown', 'keydown', 'touchstart'].forEach(function(e) { addEventListener(e, wake, true); });
    if (!A.timer) A.timer = setInterval(function() {
      var states = Object.keys(A.contexts).map(function(k) { return A.contexts[k].ctx.state + ' ' + k + ' Hz'; }).join(', ');
      console.log('[audio] ' + states + ', ' + A.streams + ' stream(s), ' + A.played + ' frames played, peak ' + A.peak.toFixed(3) + ', ' + A.under + ' underruns');
    }, 5000);
  }
  var ring32 = HEAPU32.subarray(ring >> 2, (ring >> 2) + 4), capacity = ring32[2], channels = ring32[3];
  A.streams++;
  c.ready.then(function() {
    var node = new AudioWorkletNode(c.ctx, 'ecv-ring', {numberOfInputs : 0, numberOfOutputs : 1, outputChannelCount : [channels],
      processorOptions : {buffer : HEAPU8.buffer, ring : ring, capacity : capacity, channels : channels}});
    var last = [0, 0, 0];
    node.port.onmessage = function(e) {
      A.played += e.data[0] - last[0], A.under += e.data[1] - last[1], A.peak = Math.max(A.peak, e.data[2]), last = e.data;
    };
    node.connect(c.ctx.destination);
    A['node' + ring] = node;
  });
});
EM_JS(void, sles_page_close, (PageRing *ring), {
  var A = globalThis.__ecvAudio, node = A && A['node' + ring];
  if (node) node.disconnect(), delete A['node' + ring], A.streams--;
});
static float sles_sample(const uint8_t *p, int encoding) {
  switch (encoding) {
    case MOTU_PCM_16: return *(const int16_t *) p / 32768.f;
    case MOTU_PCM_FLOAT: return *(const float *) p;
    case MOTU_PCM_8: return (*p - 128) / 128.f;
    case MOTU_PCM_32: return *(const int32_t *) p / 2147483648.f;
    case MOTU_PCM_24: return (int32_t) ((uint32_t) p[0] << 8 | (uint32_t) p[1] << 16 | (uint32_t) p[2] << 24) / 2147483648.f;
    default: return 0;
  }
}
static int sles_page_sink(const MotuAudio *a, const void *data, int32_t frames) {
  static const bool page = EM_ASM_INT({ return typeof AudioWorkletNode !== 'undefined' || typeof WorkerGlobalScope !== 'undefined'; });
  if (!page) return 0;  // under Node: no page
  static std::mutex lock;
  static std::unordered_map<const MotuAudio *, PageRing *> rings;
  PageRing *ring;
  {
    std::lock_guard<std::mutex> l(lock);
    auto it = rings.find(a);
    if (!data) {  // closing: the page lets go of its ring (whose memory stays: the worklet may still read it)
      void (*close)(PageRing *) = [](PageRing *r) { sles_page_close(r); };
      if (it != rings.end()) emscripten_async_run_in_main_runtime_thread(EM_FUNC_SIG_VI, (void *) close, it->second), rings.erase(it);
      return 1;
    }
    if (it == rings.end()) {
      uint32_t capacity = (uint32_t) a->rate / 2;  // 500 ms
      ring = (PageRing *) calloc(1, sizeof(PageRing) + sizeof(float) * capacity * a->channels);
      ring->capacity = capacity, ring->channels = (uint32_t) a->channels;
      rings[a] = ring;
      void (*open)(PageRing *, int) = [](PageRing *r, int rate) { sles_page_open(r, rate); };
      emscripten_async_run_in_main_runtime_thread(EM_FUNC_SIG_VII, (void *) open, ring, a->rate);
    } else ring = it->second;
  }
  uint32_t w = ring->write.load(std::memory_order_relaxed), r = ring->read.load(std::memory_order_acquire);
  uint32_t room = ring->capacity - (w - r), n = std::min<uint32_t>((uint32_t) frames, room);  // what does not fit is dropped
  const int bytes = a->frameBytes / a->channels;
  const uint8_t *from = (const uint8_t *) data;
  for (uint32_t i = 0; i < n; i++) {
    float *to = &ring->samples[(size_t) ((w + i) % ring->capacity) * ring->channels];
    for (uint32_t c = 0; c < ring->channels; c++, from += bytes) to[c] = sles_sample(from, a->encoding);
  }
  ring->write.store(w + n, std::memory_order_release);
  // Now and then, the other half of the page's report: the device's underruns (the app's own thread too late for audio.c's
  // clock), and how much the page's ring holds.
  static thread_local double said;
  if (emscripten_get_now() - said > 60000) {
    said = emscripten_get_now();
    int32_t xruns;
    motu_audio_position((MotuAudio *) a, nullptr, nullptr, nullptr, &xruns);
    say("opensles: stream %p: %d underruns of the device, the page's ring %u ms, %u frames dropped", (void *) a, xruns,
        (w + n - ring->read.load()) * 1000 / (uint32_t) a->rate, (uint32_t) frames - n);
  }
  return 1;  // played here: not to the AudioTrack (see audio.h)
}
#endif

namespace sles {

typedef uint32_t SLresult;
enum : SLresult {
  SUCCESS = 0, PRECONDITIONS_VIOLATED = 1, PARAMETER_INVALID = 2, MEMORY_FAILURE = 3, RESOURCE_ERROR = 4,
  BUFFER_INSUFFICIENT = 7, CONTENT_UNSUPPORTED = 9, FEATURE_UNSUPPORTED = 12, INTERNAL_ERROR = 13,
};
enum { UNREALIZED = 1, REALIZED = 2 };
enum { PLAYSTATE_STOPPED = 1, PLAYSTATE_PAUSED = 2, PLAYSTATE_PLAYING = 3 };
enum { EVENT_HEADATMARKER = 2, EVENT_HEADATNEWPOS = 4, EVENT_HEADMOVING = 8, EVENT_HEADSTALLED = 16 };
enum : uint32_t { LOC_URI = 1, LOC_OUTPUTMIX = 4, LOC_BUFFERQUEUE = 6, LOC_ANDROIDFD = 0x800007BC,
                  LOC_ANDROIDSIMPLEBUFFERQUEUE = 0x800007BD, LOC_ANDROIDBUFFERQUEUE = 0x800007BE };
enum { FORMAT_PCM = 2, FORMAT_PCM_EX = 4 };
enum { REPRESENTATION_SIGNED = 1, REPRESENTATION_UNSIGNED = 2, REPRESENTATION_FLOAT = 3 };
enum { PERFORMANCE_NONE = 0, PERFORMANCE_LATENCY = 1, PERFORMANCE_LATENCY_EFFECTS = 2, PERFORMANCE_POWER_SAVING = 3 };
enum { OBJECTID_ENGINE = 0x1001, OBJECTID_AUDIOPLAYER = 0x1004, OBJECTID_OUTPUTMIX = 0x1009 };

struct Iid { uint32_t time_low; uint16_t time_mid, time_hi_and_version, clock_seq; uint8_t node[6]; };  // the same in both ABIs

#define IIDS(X) X(NULL) X(OBJECT) X(AUDIOIODEVICECAPABILITIES) X(LED) X(VIBRA) X(METADATAEXTRACTION) X(METADATATRAVERSAL) \
    X(DYNAMICSOURCE) X(OUTPUTMIX) X(PLAY) X(PREFETCHSTATUS) X(PLAYBACKRATE) X(SEEK) X(RECORD) X(EQUALIZER) X(VOLUME) \
    X(DEVICEVOLUME) X(BUFFERQUEUE) X(PRESETREVERB) X(ENVIRONMENTALREVERB) X(EFFECTSEND) X(3DGROUPING) X(3DCOMMIT) \
    X(3DLOCATION) X(3DDOPPLER) X(3DSOURCE) X(3DMACROSCOPIC) X(MUTESOLO) X(DYNAMICINTERFACEMANAGEMENT) X(MIDIMESSAGE) \
    X(MIDIMUTESOLO) X(MIDITEMPO) X(MIDITIME) X(AUDIODECODERCAPABILITIES) X(AUDIOENCODERCAPABILITIES) X(AUDIOENCODER) \
    X(BASSBOOST) X(PITCH) X(RATEPITCH) X(VIRTUALIZER) X(VISUALIZATION) X(ENGINE) X(ENGINECAPABILITIES) X(THREADSYNC) \
    X(ANDROIDEFFECT) X(ANDROIDEFFECTSEND) X(ANDROIDEFFECTCAPABILITIES) X(ANDROIDCONFIGURATION) X(ANDROIDSIMPLEBUFFERQUEUE) \
    X(ANDROIDBUFFERQUEUESOURCE) X(ANDROIDACOUSTICECHOCANCELLATION) X(ANDROIDAUTOMATICGAINCONTROL) X(ANDROIDNOISESUPPRESSION)
#define IID_ENUM(n) I_##n,
enum { IIDS(IID_ENUM) IID_COUNT };
#define IID_NAME(n) #n,
static const char *iid_names[] = {IIDS(IID_NAME)};
static Iid iid_values[IID_COUNT];
static uint64_t iid_words[IID_COUNT];  // SL_IID_<name>, a guest pointer variable each: its address is the data symbol

static int iid_index(uint64_t id) {
  if (!id) return -1;
  for (int i = 0; i < IID_COUNT; i++)
    if (id == (uintptr_t) &iid_values[i] || memcmp((const void *) (uintptr_t) id, &iid_values[i], sizeof(Iid)) == 0) return i;
  return -1;
}

static SLresult refuse(const char *what, SLresult r) { return motu_audio_refused("OpenSL ES", what), r; }

// ---- objects

struct Object {
  uint64_t itf;  // the guest's SLObjectItf is this word's address
  uint32_t id, state;
  int32_t priority;
  uint32_t preemptable;
  uint64_t callback, callback_context;
  char exposed[IID_COUNT];
  uint64_t *(*interface)(Object *o, int iid);  // where interface [iid] lives in it, or NULL
  SLresult (*realize)(Object *o);
  void (*destroy)(Object *o);
};
template <typename T, typename F>
static T *container(F *field, F T::*member) {
  return (T *) ((char *) field - (size_t) &(((T *) nullptr)->*member));
}
static uint64_t object_table[10], mix_table[3], play_table[12], queue_table[4], volume_table[9], config_table[4], engine_table[15];

static SLresult obj_realize(Object *o, uint32_t async) {
  if (o->state != UNREALIZED) return PRECONDITIONS_VIOLATED;
  SLresult r = o->realize ? o->realize(o) : SUCCESS;
  if (r == SUCCESS) o->state = REALIZED;
  if (async && o->callback) guest_call(o->callback, (uintptr_t) o, o->callback_context, 1 /* ASYNC_TERMINATION */, r, o->state, 0);
  return r;
}
static SLresult obj_resume(Object *o, uint32_t) { return o->state == REALIZED ? SUCCESS : PRECONDITIONS_VIOLATED; }
static SLresult obj_get_state(Object *o, uint32_t *state) { return state ? (*state = o->state, SUCCESS) : PARAMETER_INVALID; }
static SLresult obj_get_interface(Object *o, uint64_t iid, uint64_t *out) {
  if (!out) return PARAMETER_INVALID;
  *out = 0;
  int i = iid_index(iid);
  if (i < 0) return PARAMETER_INVALID;
  // Only a realized object hands out interfaces, except Android's configuration, which is set before Realize.
  if (o->state != REALIZED && i != I_ANDROIDCONFIGURATION) return PRECONDITIONS_VIOLATED;
  if (i == I_OBJECT) return *out = (uintptr_t) o, SUCCESS;
  uint64_t *at = o->exposed[i] && o->interface ? o->interface(o, i) : nullptr;
  AUDIO_TRACE("OpenSL ES: GetInterface SL_IID_%s on %#x: %s", iid_names[i], o->id, at ? "given" : "unsupported");
  if (!at) return FEATURE_UNSUPPORTED;
  *out = (uintptr_t) at;
  return SUCCESS;
}
static SLresult obj_register(Object *o, uint64_t cb, uint64_t ctx) { return o->callback = cb, o->callback_context = ctx, SUCCESS; }
static void obj_abort(Object *) {}
static void obj_destroy(Object *o) {
  if (o->destroy) o->destroy(o);
  free(o);
}
static SLresult obj_set_priority(Object *o, int32_t p, uint32_t pre) { return o->priority = p, o->preemptable = pre, SUCCESS; }
static SLresult obj_get_priority(Object *o, int32_t *p, uint32_t *pre) {
  if (!p || !pre) return PARAMETER_INVALID;
  return *p = o->priority, *pre = o->preemptable, SUCCESS;
}
static SLresult obj_loss_of_control(Object *, int16_t, uint64_t *, uint32_t) { return FEATURE_UNSUPPORTED; }

// The interfaces the app asked for ([ids], guest pointers), against what this object implements beyond its implicit ones.
static SLresult expose(Object *o, const char *what, const int *implicit, const int *has, uint32_t n, const uint64_t *ids, const uint32_t *required) {
  for (const int *i = implicit; *i >= 0; i++) o->exposed[*i] = 1;
  for (uint32_t k = 0; k < n; k++) {
    int i = iid_index(ids ? ids[k] : 0);
    if (i < 0) return PARAMETER_INVALID;
    bool implemented = false;
    for (const int *h = has; *h >= 0; h++) implemented |= *h == i;
    if (implemented) o->exposed[i] = 1;
    else if (required && required[k]) {
      char text[200];
      snprintf(text, sizeof text, "the app requires SL_IID_%s on %s: motu does not implement it (SL_RESULT_FEATURE_UNSUPPORTED)", iid_names[i], what);
      return refuse(text, FEATURE_UNSUPPORTED);
    }
  }
  return SUCCESS;
}
template <typename T>
static T *new_object(uint32_t id) {
  T *o = (T *) calloc(1, sizeof(T));
  if (!o) return nullptr;
  Object *b = &o->o;
  b->itf = (uintptr_t) object_table, b->id = id, b->state = UNREALIZED;
  return o;
}

// ---- output mix

struct Mix {
  Object o;
  uint64_t mix;
};
static SLresult mix_devices(uint64_t *, int32_t *n, uint32_t *ids) {
  if (!n) return PARAMETER_INVALID;
  if (ids && *n >= 1) ids[0] = 0xFFFFFFFF;  // SL_DEFAULTDEVICEID_AUDIOOUTPUT
  return *n = 1, SUCCESS;
}
static SLresult mix_callback(uint64_t *, uint64_t, uint64_t) { return SUCCESS; }
static SLresult mix_reroute(uint64_t *, int32_t, uint32_t *) { return FEATURE_UNSUPPORTED; }
static uint64_t *mix_interface(Object *o, int i) { return i == I_OUTPUTMIX ? &((Mix *) o)->mix : nullptr; }

// ---- audio player

struct Buffer {
  const uint8_t *data;
  uint32_t size;
};
struct Player {
  Object o;
  uint64_t play, queue, volume, config;  // the interfaces
  uint32_t rate, channels, sample_bytes, frame_bytes;
  int32_t encoding;
  int32_t stream_type;
  uint32_t performance;
  MotuAudio *out;
  pthread_mutex_t lock;
  uint32_t play_state;
  int64_t position_base;  // frames played when the player last stopped
  Buffer *ring;
  uint32_t capacity, head, count, offset, index;
  uint64_t queue_callback, queue_context;
  uint64_t play_callback, play_context;
  uint32_t event_mask, marker, marker_set, update_period, last_update, marker_fired;
  int stalled;
  int16_t level;
  uint32_t mute, stereo_on;
  int16_t stereo;
  jobject proxy;
};
static Player *of_play(uint64_t *self) { return container(self, &Player::play); }
static Player *of_queue(uint64_t *self) { return container(self, &Player::queue); }
static Player *of_volume(uint64_t *self) { return container(self, &Player::volume); }
static Player *of_config(uint64_t *self) { return container(self, &Player::config); }

static void apply_volume(Player *p) {
  if (!p->out) return;
  float gain = p->mute ? 0.f : powf(10.f, (float) p->level / 2000.f), left = gain, right = gain;
  if (p->stereo_on && p->channels <= 2) {
    float pan = p->stereo / 1000.f;
    if (pan > 0) left *= 1.f - pan;
    else right *= 1.f + pan;
  }
  motu_audio_volume(p->out, left, right);
}

// The track asks for [frames]: taken from the queued buffers in order; each buffer taken whole is handed back, on this
// (the stream's) thread, by the app's callback.
static int32_t player_pull(void *context, void *buffer, int32_t frames) {
  Player *p = (Player *) context;
  uint8_t *to = (uint8_t *) buffer;
  size_t want = (size_t) frames * p->frame_bytes, got = 0;
  uint32_t done = 0;
  pthread_mutex_lock(&p->lock);
  while (got < want && p->count > 0) {
    Buffer *b = &p->ring[p->head];
    size_t n = std::min<size_t>(b->size - p->offset, want - got);
    memcpy(to + got, b->data + p->offset, n);
    got += n, p->offset += n;
    if (p->offset >= b->size) p->head = (p->head + 1) % p->capacity, p->count--, p->offset = 0, p->index++, done++;
  }
  bool stalled_now = got < want;
  bool stall_event = stalled_now && !p->stalled && (p->event_mask & EVENT_HEADSTALLED);
  bool moving_event = !stalled_now && p->stalled && (p->event_mask & EVENT_HEADMOVING);
  p->stalled = stalled_now;
  uint64_t cb = p->queue_callback, ctx = p->queue_context;
  pthread_mutex_unlock(&p->lock);
  for (uint32_t i = 0; i < done && cb; i++) guest_call(cb, (uintptr_t) &p->queue, ctx);
  if (uint64_t pcb = p->play_callback) {
    uint64_t self = (uintptr_t) &p->play;
    if (stall_event) guest_call(pcb, self, p->play_context, (uint64_t) EVENT_HEADSTALLED);
    if (moving_event) guest_call(pcb, self, p->play_context, (uint64_t) EVENT_HEADMOVING);
    if (p->event_mask & (EVENT_HEADATMARKER | EVENT_HEADATNEWPOS)) {
      int64_t played;
      motu_audio_position(p->out, &played, nullptr, nullptr, nullptr);
      uint32_t ms = (uint32_t) ((played - p->position_base) * 1000 / p->rate);
      if ((p->event_mask & EVENT_HEADATMARKER) && p->marker_set && !p->marker_fired && ms >= p->marker)
        p->marker_fired = 1, guest_call(pcb, self, p->play_context, (uint64_t) EVENT_HEADATMARKER);
      if ((p->event_mask & EVENT_HEADATNEWPOS) && p->update_period && ms >= p->last_update + p->update_period)
        p->last_update = ms - ms % p->update_period, guest_call(pcb, self, p->play_context, (uint64_t) EVENT_HEADATNEWPOS);
    }
  }
  return (int32_t) (got / p->frame_bytes);
}

static SLresult play_set_state(uint64_t *self, uint32_t state) {
  Player *p = of_play(self);
  if (state < PLAYSTATE_STOPPED || state > PLAYSTATE_PLAYING) return PARAMETER_INVALID;
  if (state == p->play_state) return SUCCESS;
  p->play_state = state;
  AUDIO_TRACE("OpenSL ES: player %p SetPlayState %u", (void *) p, state);
  if (state == PLAYSTATE_PLAYING) motu_audio_play(p->out);
  else if (state == PLAYSTATE_PAUSED) motu_audio_pause(p->out);
  else {  // the position goes back to the start; the queued buffers stay (Clear empties them)
    motu_audio_stop(p->out, 0);
    motu_audio_position(p->out, &p->position_base, nullptr, nullptr, nullptr);
    p->last_update = p->marker_fired = 0;
  }
  return SUCCESS;
}
static SLresult play_get_state(uint64_t *self, uint32_t *s) { return s ? (*s = of_play(self)->play_state, SUCCESS) : PARAMETER_INVALID; }
static SLresult play_get_duration(uint64_t *, uint32_t *ms) { return ms ? (*ms = 0xFFFFFFFF, SUCCESS) : PARAMETER_INVALID; }
static SLresult play_get_position(uint64_t *self, uint32_t *ms) {
  Player *p = of_play(self);
  if (!ms) return PARAMETER_INVALID;
  int64_t played;
  motu_audio_position(p->out, &played, nullptr, nullptr, nullptr);
  *ms = p->play_state == PLAYSTATE_STOPPED ? 0 : (uint32_t) ((played - p->position_base) * 1000 / p->rate);
  return SUCCESS;
}
static SLresult play_register(uint64_t *self, uint64_t cb, uint64_t ctx) {
  Player *p = of_play(self);
  return p->play_callback = cb, p->play_context = ctx, SUCCESS;
}
static SLresult play_set_mask(uint64_t *self, uint32_t m) { return of_play(self)->event_mask = m, SUCCESS; }
static SLresult play_get_mask(uint64_t *self, uint32_t *m) { return m ? (*m = of_play(self)->event_mask, SUCCESS) : PARAMETER_INVALID; }
static SLresult play_set_marker(uint64_t *self, uint32_t ms) {
  Player *p = of_play(self);
  return p->marker = ms, p->marker_set = 1, p->marker_fired = 0, SUCCESS;
}
static SLresult play_clear_marker(uint64_t *self) { return of_play(self)->marker_set = 0, SUCCESS; }
static SLresult play_get_marker(uint64_t *self, uint32_t *ms) {
  Player *p = of_play(self);
  if (!ms) return PARAMETER_INVALID;
  return p->marker_set ? (*ms = p->marker, SUCCESS) : PRECONDITIONS_VIOLATED;
}
static SLresult play_set_period(uint64_t *self, uint32_t ms) { return ms ? (of_play(self)->update_period = ms, SUCCESS) : PARAMETER_INVALID; }
static SLresult play_get_period(uint64_t *self, uint32_t *ms) {
  if (!ms) return PARAMETER_INVALID;
  return *ms = of_play(self)->update_period ? of_play(self)->update_period : 1000, SUCCESS;
}

// SLBufferQueueItf and SLAndroidSimpleBufferQueueItf are the same shape: one implementation serves both.
static SLresult queue_enqueue(uint64_t *self, const uint8_t *buffer, uint32_t size) {
  Player *p = of_queue(self);
  if (!buffer || size == 0) return PARAMETER_INVALID;
  pthread_mutex_lock(&p->lock);
  if (p->index < 3) AUDIO_TRACE("OpenSL ES: player %p Enqueue %u bytes (%u queued)", (void *) p, size, p->count);
  if (p->count == p->capacity) return pthread_mutex_unlock(&p->lock), BUFFER_INSUFFICIENT;
  p->ring[(p->head + p->count++) % p->capacity] = {buffer, size};
  pthread_mutex_unlock(&p->lock);
  return SUCCESS;
}
static SLresult queue_clear(uint64_t *self) {
  Player *p = of_queue(self);
  pthread_mutex_lock(&p->lock);
  p->head = p->count = p->offset = 0;
  pthread_mutex_unlock(&p->lock);
  return SUCCESS;
}
static SLresult queue_get_state(uint64_t *self, uint32_t *s) {  // {count, index}
  Player *p = of_queue(self);
  if (!s) return PARAMETER_INVALID;
  pthread_mutex_lock(&p->lock);
  s[0] = p->count, s[1] = p->index;
  pthread_mutex_unlock(&p->lock);
  return SUCCESS;
}
static SLresult queue_register(uint64_t *self, uint64_t cb, uint64_t ctx) {
  Player *p = of_queue(self);
  if (p->play_state != PLAYSTATE_STOPPED) return PRECONDITIONS_VIOLATED;  // as on Android
  pthread_mutex_lock(&p->lock);
  p->queue_callback = cb, p->queue_context = ctx;
  pthread_mutex_unlock(&p->lock);
  return SUCCESS;
}

static SLresult vol_set(uint64_t *self, int16_t l) {
  Player *p = of_volume(self);
  if (l > 0) return PARAMETER_INVALID;
  return p->level = l, apply_volume(p), SUCCESS;
}
static SLresult vol_get(uint64_t *self, int16_t *l) { return l ? (*l = of_volume(self)->level, SUCCESS) : PARAMETER_INVALID; }
static SLresult vol_max(uint64_t *, int16_t *l) { return l ? (*l = 0, SUCCESS) : PARAMETER_INVALID; }
static SLresult vol_set_mute(uint64_t *self, uint32_t m) {
  Player *p = of_volume(self);
  return p->mute = m, apply_volume(p), SUCCESS;
}
static SLresult vol_get_mute(uint64_t *self, uint32_t *m) { return m ? (*m = of_volume(self)->mute, SUCCESS) : PARAMETER_INVALID; }
static SLresult vol_enable_stereo(uint64_t *self, uint32_t e) {
  Player *p = of_volume(self);
  return p->stereo_on = e, apply_volume(p), SUCCESS;
}
static SLresult vol_is_stereo(uint64_t *self, uint32_t *e) { return e ? (*e = of_volume(self)->stereo_on, SUCCESS) : PARAMETER_INVALID; }
static SLresult vol_set_stereo(uint64_t *self, int16_t s) {
  Player *p = of_volume(self);
  if (s < -1000 || s > 1000) return PARAMETER_INVALID;
  return p->stereo = s, apply_volume(p), SUCCESS;
}
static SLresult vol_get_stereo(uint64_t *self, int16_t *s) { return s ? (*s = of_volume(self)->stereo, SUCCESS) : PARAMETER_INVALID; }

static SLresult config_set(uint64_t *self, const char *key, const void *value, uint32_t size) {
  Player *p = of_config(self);
  if (!key || !value) return PARAMETER_INVALID;
  if (p->o.state != UNREALIZED) return PRECONDITIONS_VIOLATED;  // configuration precedes Realize
  if (!strcmp(key, "androidPlaybackStreamType") && size >= 4) return p->stream_type = *(const int32_t *) value, SUCCESS;
  if (!strcmp(key, "androidPerformanceMode") && size >= 4) {
    uint32_t m = *(const uint32_t *) value;
    if (m > PERFORMANCE_POWER_SAVING) return PARAMETER_INVALID;
    return p->performance = m, SUCCESS;
  }
  return PARAMETER_INVALID;
}
static SLresult config_get(uint64_t *self, const char *key, uint32_t *size, void *value) {
  Player *p = of_config(self);
  if (!key || !size) return PARAMETER_INVALID;
  const void *v;
  if (!strcmp(key, "androidPlaybackStreamType")) v = &p->stream_type;
  else if (!strcmp(key, "androidPerformanceMode")) v = &p->performance;
  else return PARAMETER_INVALID;
  if (!value) return *size = 4, SUCCESS;
  if (*size < 4) return BUFFER_INSUFFICIENT;
  return memcpy(value, v, 4), *size = 4, SUCCESS;
}
// SL_ANDROID_JAVA_PROXY_ROUTING: the player's AudioTrack itself, as Android hands it (an AudioRouting).
static SLresult config_acquire(uint64_t *self, uint32_t type, uint64_t *out) {
  Player *p = of_config(self);
  if (!out || type != 1) return PARAMETER_INVALID;
  if (p->o.state != REALIZED || !p->out) return PRECONDITIONS_VIOLATED;
  JNIEnv *env = motu_env();
  if (!env) return INTERNAL_ERROR;
  if (!p->proxy) p->proxy = env->NewGlobalRef(p->out->track);
  return *out = (uintptr_t) p->proxy, SUCCESS;
}
static SLresult config_release(uint64_t *self, uint32_t type) {
  Player *p = of_config(self);
  if (type != 1) return PARAMETER_INVALID;
  JNIEnv *env = motu_env();
  if (p->proxy && env) env->DeleteGlobalRef(p->proxy), p->proxy = nullptr;
  return SUCCESS;
}

static uint64_t *player_interface(Object *o, int i) {
  Player *p = (Player *) o;
  switch (i) {
  case I_PLAY: return &p->play;
  case I_BUFFERQUEUE: case I_ANDROIDSIMPLEBUFFERQUEUE: return &p->queue;
  case I_VOLUME: return &p->volume;
  case I_ANDROIDCONFIGURATION: return &p->config;
  default: return nullptr;
  }
}
static SLresult player_realize(Object *o) {
  Player *p = (Player *) o;
  int low = p->performance == PERFORMANCE_LATENCY || p->performance == PERFORMANCE_LATENCY_EFFECTS;
  int32_t burst = low ? (int32_t) p->rate / 250 : (int32_t) p->rate / 100, capacity = burst * 2;
#ifdef __EMSCRIPTEN__
  // In a page the hardware's buffer is the page's ring (see the page's speaker): 125 ms, so that this thread, when it is held
  // up (JNI waiting out a collection), fills it again where a 2-burst buffer would have run dry and lost that time.
  capacity = std::max(capacity, (int32_t) p->rate / 8);
#endif
  p->out = motu_audio_open("OpenSL ES", (int32_t) p->rate, (int32_t) p->channels, p->encoding, (int32_t) p->sample_bytes, burst,
                           capacity, low, player_pull, p);
  if (!p->out) return CONTENT_UNSUPPORTED;  // the app's Android refused the format
  apply_volume(p);
  return SUCCESS;
}
static void player_destroy(Object *o) {
  Player *p = (Player *) o;
  if (p->out) motu_audio_close(p->out);
  JNIEnv *env = motu_env();
  if (p->proxy && env) env->DeleteGlobalRef(p->proxy);
  pthread_mutex_destroy(&p->lock);
  free(p->ring);
}

// ---- engine

struct DataSource {  // and SLDataSink
  uint64_t locator, format;
};
struct PcmFormat {
  uint32_t format_type, channels, samples_per_sec, bits, container, channel_mask, endianness, representation;
};
struct Engine {
  Object o;
  uint64_t engine;
};
static Engine *the_engine;  // Android has one engine per process

static const int player_implicit[] = {I_OBJECT, I_DYNAMICINTERFACEMANAGEMENT, I_PLAY, -1};
static const int player_has[] = {I_PLAY, I_BUFFERQUEUE, I_ANDROIDSIMPLEBUFFERQUEUE, I_VOLUME, I_ANDROIDCONFIGURATION, -1};
static const int mix_implicit[] = {I_OBJECT, I_DYNAMICINTERFACEMANAGEMENT, I_OUTPUTMIX, -1};
static const int mix_has[] = {I_OUTPUTMIX, -1};
static const int engine_implicit[] = {I_OBJECT, I_DYNAMICINTERFACEMANAGEMENT, I_ENGINE, I_ENGINECAPABILITIES, I_AUDIOIODEVICECAPABILITIES, -1};
static const int engine_has[] = {I_ENGINE, -1};

static SLresult eng_led(uint64_t *, uint64_t *, uint32_t, uint32_t, uint64_t *, uint32_t *) {
  return refuse("the app created an LED device: there is none (SL_RESULT_FEATURE_UNSUPPORTED)", FEATURE_UNSUPPORTED);
}
static SLresult eng_vibra(uint64_t *, uint64_t *, uint32_t, uint32_t, uint64_t *, uint32_t *) {
  return refuse("the app created a vibra device: Android's OpenSL ES has none (SL_RESULT_FEATURE_UNSUPPORTED)", FEATURE_UNSUPPORTED);
}
static SLresult eng_player(uint64_t *, uint64_t *out, DataSource *src, DataSource *snk, uint32_t n, uint64_t *ids, uint32_t *required) {
  if (!out || !src || !src->locator || !snk || !snk->locator) return PARAMETER_INVALID;
  *out = 0;
  uint32_t loc = *(uint32_t *) (uintptr_t) src->locator;
  AUDIO_TRACE("OpenSL ES: CreateAudioPlayer locator %#x, %u interfaces", loc, n);
  if (loc == LOC_URI || loc == LOC_ANDROIDFD)
    return refuse("the app created a player that decodes a file or URI: motu answers PCM buffer queues only (SL_RESULT_CONTENT_UNSUPPORTED)", CONTENT_UNSUPPORTED);
  if (loc == LOC_ANDROIDBUFFERQUEUE)
    return refuse("the app created a player for an MPEG-2 TS buffer queue: motu answers PCM buffer queues only (SL_RESULT_CONTENT_UNSUPPORTED)", CONTENT_UNSUPPORTED);
  if (loc != LOC_BUFFERQUEUE && loc != LOC_ANDROIDSIMPLEBUFFERQUEUE) return PARAMETER_INVALID;
  if (*(uint32_t *) (uintptr_t) snk->locator != LOC_OUTPUTMIX) return PARAMETER_INVALID;
  uint32_t buffers = ((uint32_t *) (uintptr_t) src->locator)[1];
  auto *f = (PcmFormat *) (uintptr_t) src->format;
  if (!f || buffers == 0) return PARAMETER_INVALID;
  if (f->format_type != FORMAT_PCM && f->format_type != FORMAT_PCM_EX)
    return refuse("the app created a player for compressed data: motu answers PCM only (SL_RESULT_CONTENT_UNSUPPORTED)", CONTENT_UNSUPPORTED);
  if (f->channels < 1 || f->channels > 8) return CONTENT_UNSUPPORTED;
  uint32_t rep = f->format_type == FORMAT_PCM_EX ? f->representation : f->bits == 8 ? REPRESENTATION_UNSIGNED : REPRESENTATION_SIGNED;
  int32_t encoding;
  uint32_t bytes;
  if (f->bits == 8 && rep == REPRESENTATION_UNSIGNED) encoding = MOTU_PCM_8, bytes = 1;
  else if (f->bits == 16 && rep == REPRESENTATION_SIGNED) encoding = MOTU_PCM_16, bytes = 2;
  else if (f->bits == 24 && rep == REPRESENTATION_SIGNED) encoding = MOTU_PCM_24, bytes = 3;
  else if (f->bits == 32 && rep == REPRESENTATION_SIGNED) encoding = MOTU_PCM_32, bytes = 4;
  else if (f->bits == 32 && rep == REPRESENTATION_FLOAT) encoding = MOTU_PCM_FLOAT, bytes = 4;
  else return CONTENT_UNSUPPORTED;
  if (f->container && f->container != f->bits) return CONTENT_UNSUPPORTED;
  uint32_t rate = f->samples_per_sec / 1000;  // milliHertz
  if (rate < 4000 || rate > 192000) return CONTENT_UNSUPPORTED;
  Player *p = new_object<Player>(OBJECTID_AUDIOPLAYER);
  if (!p) return MEMORY_FAILURE;
  if (SLresult r = expose(&p->o, "an audio player", player_implicit, player_has, n, ids, required)) return free(p), r;
  p->o.interface = player_interface, p->o.realize = player_realize, p->o.destroy = player_destroy;
  p->play = (uintptr_t) play_table, p->queue = (uintptr_t) queue_table, p->volume = (uintptr_t) volume_table, p->config = (uintptr_t) config_table;
  p->rate = rate, p->channels = f->channels, p->sample_bytes = bytes, p->frame_bytes = bytes * f->channels, p->encoding = encoding;
  p->stream_type = 3 /* SL_ANDROID_STREAM_MEDIA */, p->performance = PERFORMANCE_LATENCY, p->play_state = PLAYSTATE_STOPPED;
  p->capacity = buffers, p->ring = (Buffer *) calloc(buffers, sizeof(Buffer));
  pthread_mutex_init(&p->lock, nullptr);
  *out = (uintptr_t) &p->o;
  return SUCCESS;
}
static SLresult eng_recorder(uint64_t *, uint64_t *, DataSource *, DataSource *, uint32_t, uint64_t *, uint32_t *) {
  return refuse("the app created an audio recorder (the microphone): motu does not answer audio input yet (SL_RESULT_CONTENT_UNSUPPORTED)", CONTENT_UNSUPPORTED);
}
static SLresult eng_midi(uint64_t *, uint64_t *, DataSource *, DataSource *, DataSource *, DataSource *, DataSource *, uint32_t, uint64_t *, uint32_t *) {
  return refuse("the app created a MIDI player: Android's OpenSL ES has none (SL_RESULT_FEATURE_UNSUPPORTED)", FEATURE_UNSUPPORTED);
}
static SLresult eng_listener(uint64_t *, uint64_t *, uint32_t, uint64_t *, uint32_t *) {
  return refuse("the app created a 3D listener: Android's OpenSL ES has none (SL_RESULT_FEATURE_UNSUPPORTED)", FEATURE_UNSUPPORTED);
}
static SLresult eng_3d(uint64_t *, uint64_t *, uint32_t, uint64_t *, uint32_t *) {
  return refuse("the app created a 3D group: Android's OpenSL ES has none (SL_RESULT_FEATURE_UNSUPPORTED)", FEATURE_UNSUPPORTED);
}
static SLresult eng_mix(uint64_t *, uint64_t *out, uint32_t n, uint64_t *ids, uint32_t *required) {
  if (!out) return PARAMETER_INVALID;
  *out = 0;
  Mix *m = new_object<Mix>(OBJECTID_OUTPUTMIX);
  if (!m) return MEMORY_FAILURE;
  if (SLresult r = expose(&m->o, "the output mix", mix_implicit, mix_has, n, ids, required)) return free(m), r;
  m->o.interface = mix_interface, m->mix = (uintptr_t) mix_table;
  return *out = (uintptr_t) &m->o, SUCCESS;
}
static SLresult eng_extractor(uint64_t *, uint64_t *, DataSource *, uint32_t, uint64_t *, uint32_t *) {
  return refuse("the app created a metadata extractor: motu does not decode media (SL_RESULT_FEATURE_UNSUPPORTED)", FEATURE_UNSUPPORTED);
}
static SLresult eng_extension(uint64_t *, uint64_t *, void *, uint32_t, uint32_t, uint64_t *, uint32_t *) { return FEATURE_UNSUPPORTED; }
static const int *supported(uint32_t object) {
  static const int engine[] = {I_OBJECT, I_DYNAMICINTERFACEMANAGEMENT, I_ENGINE, -1};
  static const int player[] = {I_OBJECT, I_DYNAMICINTERFACEMANAGEMENT, I_PLAY, I_BUFFERQUEUE, I_ANDROIDSIMPLEBUFFERQUEUE, I_VOLUME, I_ANDROIDCONFIGURATION, -1};
  static const int mix[] = {I_OBJECT, I_DYNAMICINTERFACEMANAGEMENT, I_OUTPUTMIX, -1};
  return object == OBJECTID_ENGINE ? engine : object == OBJECTID_AUDIOPLAYER ? player : object == OBJECTID_OUTPUTMIX ? mix : nullptr;
}
static SLresult eng_query_num(uint64_t *, uint32_t object, uint32_t *n) {
  const int *s = supported(object);
  if (!n) return PARAMETER_INVALID;
  *n = 0;
  if (!s) return FEATURE_UNSUPPORTED;
  while (s[*n] >= 0) (*n)++;
  return SUCCESS;
}
static SLresult eng_query(uint64_t *self, uint32_t object, uint32_t index, uint64_t *id) {
  uint32_t n;
  if (SLresult r = eng_query_num(self, object, &n)) return r;
  if (!id || index >= n) return PARAMETER_INVALID;
  return *id = (uintptr_t) &iid_values[supported(object)[index]], SUCCESS;
}
static SLresult eng_num_ext(uint64_t *, uint32_t *n) { return n ? (*n = 0, SUCCESS) : PARAMETER_INVALID; }
static SLresult eng_ext(uint64_t *, uint32_t, char *, int16_t *) { return PARAMETER_INVALID; }
static SLresult eng_is_ext(uint64_t *, const char *name, uint32_t *s) { return name && s ? (*s = 0, SUCCESS) : PARAMETER_INVALID; }
static uint64_t *engine_interface(Object *o, int i) { return i == I_ENGINE ? &((Engine *) o)->engine : nullptr; }
static void engine_destroy(Object *o) {
  if ((Engine *) o == the_engine) the_engine = nullptr;
}

static SLresult create_engine(uint64_t *out, uint32_t, const void *, uint32_t n, uint64_t *ids, uint32_t *required) {
  if (!out) return PARAMETER_INVALID;
  *out = 0;
  AUDIO_TRACE("OpenSL ES: slCreateEngine (%u interfaces)", n);
  if (the_engine) return RESOURCE_ERROR;
  Engine *e = new_object<Engine>(OBJECTID_ENGINE);
  if (!e) return MEMORY_FAILURE;
  if (SLresult r = expose(&e->o, "the engine", engine_implicit, engine_has, n, ids, required)) return free(e), r;
  e->o.interface = engine_interface, e->o.destroy = engine_destroy, e->engine = (uintptr_t) engine_table;
  the_engine = e;
  return *out = (uintptr_t) &e->o, SUCCESS;
}

// ---- the page's speaker


}  // namespace sles

#define SLV(table, i, fn) sles::table[i] = add_thunk("OpenSL ES " #table " " #fn, [](State *st) { call_host(st, sles::fn); })
static void init_opensles() {
  using namespace sles;
  own_libraries().push_back("libOpenSLES.so");
  for (int i = 0; i < IID_COUNT; i++) {
    iid_values[i] = {0x6d6f7475 /* "motu" */, (uint16_t) i, 0x4000, 0x8000, {'o', 'p', 'e', 'n', 's', 'l'}};
    iid_words[i] = (uintptr_t) &iid_values[i];
    data_syms[std::string("SL_IID_") + iid_names[i]] = (uintptr_t) &iid_words[i];
  }
  SLV(object_table, 0, obj_realize); SLV(object_table, 1, obj_resume); SLV(object_table, 2, obj_get_state);
  SLV(object_table, 3, obj_get_interface); SLV(object_table, 4, obj_register); SLV(object_table, 5, obj_abort);
  SLV(object_table, 6, obj_destroy); SLV(object_table, 7, obj_set_priority); SLV(object_table, 8, obj_get_priority);
  SLV(object_table, 9, obj_loss_of_control);
  SLV(mix_table, 0, mix_devices); SLV(mix_table, 1, mix_callback); SLV(mix_table, 2, mix_reroute);
  SLV(play_table, 0, play_set_state); SLV(play_table, 1, play_get_state); SLV(play_table, 2, play_get_duration);
  SLV(play_table, 3, play_get_position); SLV(play_table, 4, play_register); SLV(play_table, 5, play_set_mask);
  SLV(play_table, 6, play_get_mask); SLV(play_table, 7, play_set_marker); SLV(play_table, 8, play_clear_marker);
  SLV(play_table, 9, play_get_marker); SLV(play_table, 10, play_set_period); SLV(play_table, 11, play_get_period);
  SLV(queue_table, 0, queue_enqueue); SLV(queue_table, 1, queue_clear); SLV(queue_table, 2, queue_get_state); SLV(queue_table, 3, queue_register);
  SLV(volume_table, 0, vol_set); SLV(volume_table, 1, vol_get); SLV(volume_table, 2, vol_max); SLV(volume_table, 3, vol_set_mute);
  SLV(volume_table, 4, vol_get_mute); SLV(volume_table, 5, vol_enable_stereo); SLV(volume_table, 6, vol_is_stereo);
  SLV(volume_table, 7, vol_set_stereo); SLV(volume_table, 8, vol_get_stereo);
  SLV(config_table, 0, config_set); SLV(config_table, 1, config_get); SLV(config_table, 2, config_acquire); SLV(config_table, 3, config_release);
  SLV(engine_table, 0, eng_led); SLV(engine_table, 1, eng_vibra); SLV(engine_table, 2, eng_player); SLV(engine_table, 3, eng_recorder);
  SLV(engine_table, 4, eng_midi); SLV(engine_table, 5, eng_listener); SLV(engine_table, 6, eng_3d); SLV(engine_table, 7, eng_mix);
  SLV(engine_table, 8, eng_extractor); SLV(engine_table, 9, eng_extension); SLV(engine_table, 10, eng_query_num);
  SLV(engine_table, 11, eng_query); SLV(engine_table, 12, eng_num_ext); SLV(engine_table, 13, eng_ext); SLV(engine_table, 14, eng_is_ext);
  LIBC("slCreateEngine", create_engine);
  LIBC("slQueryNumSupportedEngineInterfaces", +[](uint32_t *n) { return n ? (*n = 1, SUCCESS) : PARAMETER_INVALID; });
  LIBC("slQuerySupportedEngineInterfaces", +[](uint32_t index, uint64_t *id) {
    return !id || index > 0 ? PARAMETER_INVALID : (*id = (uintptr_t) &iid_values[I_ENGINE], SUCCESS);
  });
#ifdef __EMSCRIPTEN__
  motu_audio_sink = sles_page_sink;
#endif
}
#undef SLV
#undef IIDS
#undef IID_ENUM
#undef IID_NAME

ECV_EXTENSION(opensles, init_opensles, nullptr);
