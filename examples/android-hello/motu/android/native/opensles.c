// OpenSL ES (libOpenSLES) as Android ships it for PCM output: an engine, an output mix, and audio players fed
// by a buffer queue, each player an AudioTrack of the app's own Android (audio.c). As in Android's
// implementation, a queued buffer is handed back (its callback runs) once the track has taken all of it, on
// the player's own thread; Realize is where the track is made, with the configuration set before it.
//
// Android's rules hold: an object is used only once realized; an explicit interface the app did not request
// at creation is not handed out; a required interface motu does not implement fails the creation. What motu
// does not answer — a player decoding a file or URI, the recorder (the microphone), the MIDI player, the
// effects — is refused with Android's result for it, and said on the app's log and in motu's audio witness.
#include "audio.h"

#include <math.h>
#include <stddef.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

typedef uint32_t SLuint32;
typedef int32_t SLint32;
typedef uint16_t SLuint16;
typedef int16_t SLint16;
typedef uint8_t SLuint8;
typedef SLuint32 SLresult, SLboolean, SLmillisecond;
typedef SLint16 SLmillibel, SLpermille;
typedef SLuint8 SLchar;

enum {
    SUCCESS = 0, PRECONDITIONS_VIOLATED = 1, PARAMETER_INVALID = 2, MEMORY_FAILURE = 3, RESOURCE_ERROR = 4,
    BUFFER_INSUFFICIENT = 7, CONTENT_UNSUPPORTED = 9, FEATURE_UNSUPPORTED = 12, INTERNAL_ERROR = 13,
};
enum { UNREALIZED = 1, REALIZED = 2 };
enum { PLAYSTATE_STOPPED = 1, PLAYSTATE_PAUSED = 2, PLAYSTATE_PLAYING = 3 };
enum { EVENT_HEADATMARKER = 2, EVENT_HEADATNEWPOS = 4, EVENT_HEADMOVING = 8, EVENT_HEADSTALLED = 16 };
enum { LOC_URI = 1, LOC_OUTPUTMIX = 4, LOC_BUFFERQUEUE = 6, LOC_ANDROIDFD = 0x800007BC,
       LOC_ANDROIDSIMPLEBUFFERQUEUE = 0x800007BD, LOC_ANDROIDBUFFERQUEUE = 0x800007BE };
enum { FORMAT_PCM = 2, FORMAT_PCM_EX = 4 };
enum { REPRESENTATION_SIGNED = 1, REPRESENTATION_UNSIGNED = 2, REPRESENTATION_FLOAT = 3 };
enum { PERFORMANCE_NONE = 0, PERFORMANCE_LATENCY = 1, PERFORMANCE_LATENCY_EFFECTS = 2, PERFORMANCE_POWER_SAVING = 3 };
enum { OBJECTID_ENGINE = 0x1001, OBJECTID_AUDIOPLAYER = 0x1004, OBJECTID_AUDIORECORDER = 0x1005, OBJECTID_OUTPUTMIX = 0x1009 };

typedef const struct SLInterfaceID_ {
    SLuint32 time_low; SLuint16 time_mid, time_hi_and_version, clock_seq; SLuint8 node[6];
} *SLInterfaceID;

// Every interface ID Android's libOpenSLES exports: an app links them, whether or not it uses them. Their values
// are motu's own (distinct, stable); an app compares the pointers it was given.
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
static const char *iidNames[] = { IIDS(IID_NAME) };
static struct SLInterfaceID_ iidValues[IID_COUNT];
__attribute__((constructor)) static void makeIids(void) {
    for (int i = 0; i < IID_COUNT; i++)
        iidValues[i] = (struct SLInterfaceID_){ 0x6d6f7475 /* "motu" */, (SLuint16)i, 0x4000, 0x8000, { 'o', 'p', 'e', 'n', 's', 'l' } };
}
#define IID_EXPORT(n) __attribute__((visibility("default"))) const SLInterfaceID SL_IID_##n = &iidValues[I_##n]; \
    extern __typeof__(SL_IID_##n) bionic_SL_IID_##n __attribute__((alias("SL_IID_" #n), visibility("default")));
IIDS(IID_EXPORT)

static int iidIndex(SLInterfaceID id) {
    if (!id) return -1;
    for (int i = 0; i < IID_COUNT; i++) if (id == &iidValues[i] || memcmp(id, &iidValues[i], sizeof *id) == 0) return i;
    return -1;
}

// ---- objects

typedef const struct SLObjectItf_ *const *SLObjectItf;
typedef void (*slObjectCallback)(SLObjectItf caller, const void *pContext, SLuint32 event, SLresult result, SLuint32 param, void *pInterface);
struct SLObjectItf_ {
    SLresult (*Realize)(SLObjectItf self, SLboolean async);
    SLresult (*Resume)(SLObjectItf self, SLboolean async);
    SLresult (*GetState)(SLObjectItf self, SLuint32 *pState);
    SLresult (*GetInterface)(SLObjectItf self, const SLInterfaceID iid, void *pInterface);
    SLresult (*RegisterCallback)(SLObjectItf self, slObjectCallback callback, void *pContext);
    void (*AbortAsyncOperation)(SLObjectItf self);
    void (*Destroy)(SLObjectItf self);
    SLresult (*SetPriority)(SLObjectItf self, SLint32 priority, SLboolean preemptable);
    SLresult (*GetPriority)(SLObjectItf self, SLint32 *pPriority, SLboolean *pPreemptable);
    SLresult (*SetLossOfControlInterfaces)(SLObjectItf self, SLint16 numInterfaces, SLInterfaceID *pInterfaceIDs, SLboolean enabled);
};

/** What every object starts with: its SLObjectItf is the address of [itf]. */
typedef struct Object {
    const struct SLObjectItf_ *itf;
    SLuint32 id, state;
    SLint32 priority; SLboolean preemptable;
    slObjectCallback callback; void *callbackContext;
    char exposed[IID_COUNT];   // the interfaces this object hands out
    void *(*interface)(struct Object *o, int iid); // where interface [iid] lives in it, or NULL
    SLresult (*realize)(struct Object *o);
    void (*destroy)(struct Object *o);
} Object;

#define OBJECT_OF(self) ((Object *)(self))
#define CONTAINER(type, field, p) ((type *)((char *)(p) - offsetof(type, field)))

static SLresult objRealize(SLObjectItf self, SLboolean async) {
    Object *o = OBJECT_OF(self);
    AUDIO_TRACE("OpenSL ES: Realize object %#x (%p)", o->id, (void *)o);
    if (o->state != UNREALIZED) return PRECONDITIONS_VIOLATED;
    SLresult r = o->realize ? o->realize(o) : SUCCESS;
    if (r == SUCCESS) o->state = REALIZED;
    if (async && o->callback) o->callback(self, o->callbackContext, 1 /* SL_OBJECT_EVENT_ASYNC_TERMINATION */, r, o->state, NULL);
    return r;
}
static SLresult objResume(SLObjectItf self, SLboolean async) { (void)async; return OBJECT_OF(self)->state == REALIZED ? SUCCESS : PRECONDITIONS_VIOLATED; }
static SLresult objGetState(SLObjectItf self, SLuint32 *state) { if (!state) return PARAMETER_INVALID; *state = OBJECT_OF(self)->state; return SUCCESS; }
static SLresult objGetInterface(SLObjectItf self, const SLInterfaceID iid, void *out) {
    Object *o = OBJECT_OF(self);
    if (!out) return PARAMETER_INVALID;
    *(void **)out = NULL;
    int i = iidIndex(iid);
    if (i < 0) return PARAMETER_INVALID;
    // Only a realized object hands out interfaces — except Android's configuration, which exists to be set
    // BEFORE Realize (the performance mode, the stream type).
    if (o->state != REALIZED && i != I_ANDROIDCONFIGURATION) return PRECONDITIONS_VIOLATED;
    if (i == I_OBJECT) { *(void **)out = (void *)self; return SUCCESS; }
    void *at = o->exposed[i] && o->interface ? o->interface(o, i) : NULL;
    AUDIO_TRACE("OpenSL ES: GetInterface SL_IID_%s on %#x: %s", iidNames[i], o->id, at ? "given" : "unsupported");
    if (!at) return FEATURE_UNSUPPORTED;
    *(void **)out = at;
    return SUCCESS;
}
static SLresult objRegisterCallback(SLObjectItf self, slObjectCallback cb, void *ctx) {
    OBJECT_OF(self)->callback = cb; OBJECT_OF(self)->callbackContext = ctx; return SUCCESS;
}
static void objAbort(SLObjectItf self) { (void)self; }
static void objDestroy(SLObjectItf self) { Object *o = OBJECT_OF(self); if (o->destroy) o->destroy(o); free(o); }
static SLresult objSetPriority(SLObjectItf self, SLint32 p, SLboolean pre) { OBJECT_OF(self)->priority = p; OBJECT_OF(self)->preemptable = pre; return SUCCESS; }
static SLresult objGetPriority(SLObjectItf self, SLint32 *p, SLboolean *pre) {
    if (!p || !pre) return PARAMETER_INVALID;
    *p = OBJECT_OF(self)->priority; *pre = OBJECT_OF(self)->preemptable; return SUCCESS;
}
static SLresult objLossOfControl(SLObjectItf self, SLint16 n, SLInterfaceID *ids, SLboolean e) { (void)self; (void)n; (void)ids; (void)e; return FEATURE_UNSUPPORTED; }
static const struct SLObjectItf_ objectItf = { objRealize, objResume, objGetState, objGetInterface, objRegisterCallback,
    objAbort, objDestroy, objSetPriority, objGetPriority, objLossOfControl };

/**
 * The interfaces the app asked for, against what this object implements ([has]) beyond its implicit ones
 * ([implicit]). A required one motu does not implement fails the creation, as a device that lacks it fails it.
 */
static SLresult expose(Object *o, const char *what, const int *implicit, const int *has, SLuint32 n, const SLInterfaceID *ids, const SLboolean *required) {
    for (const int *i = implicit; *i >= 0; i++) o->exposed[*i] = 1;
    for (SLuint32 k = 0; k < n; k++) {
        int i = iidIndex(ids ? ids[k] : NULL);
        if (i < 0) return PARAMETER_INVALID;
        int implemented = 0;
        for (const int *h = has; *h >= 0; h++) if (*h == i) implemented = 1;
        if (implemented) o->exposed[i] = 1;
        else if (required && required[k]) {
            char text[200];
            snprintf(text, sizeof text, "the app requires SL_IID_%s on %s: motu does not implement it (SL_RESULT_FEATURE_UNSUPPORTED)", iidNames[i], what);
            motu_audio_refused("OpenSL ES", text);
            return FEATURE_UNSUPPORTED;
        }
    }
    return SUCCESS;
}

static Object *newObject(size_t size, SLuint32 id) {
    Object *o = calloc(1, size);
    if (!o) return NULL;
    o->itf = &objectItf; o->id = id; o->state = UNREALIZED;
    return o;
}

// ---- output mix

typedef const struct SLOutputMixItf_ *const *SLOutputMixItf;
typedef void (*slMixDeviceChangeCallback)(SLOutputMixItf caller, void *pContext);
struct SLOutputMixItf_ {
    SLresult (*GetDestinationOutputDeviceIDs)(SLOutputMixItf self, SLint32 *pNumDevices, SLuint32 *pDeviceIDs);
    SLresult (*RegisterDeviceChangeCallback)(SLOutputMixItf self, slMixDeviceChangeCallback callback, void *pContext);
    SLresult (*ReRoute)(SLOutputMixItf self, SLint32 numOutputDevices, SLuint32 *pOutputDeviceIDs);
};
typedef struct Mix { Object o; const struct SLOutputMixItf_ *mix; } Mix;

static SLresult mixDevices(SLOutputMixItf self, SLint32 *n, SLuint32 *ids) {
    (void)self;
    if (!n) return PARAMETER_INVALID;
    if (ids && *n >= 1) ids[0] = 0xFFFFFFFF; // SL_DEFAULTDEVICEID_AUDIOOUTPUT
    *n = 1;
    return SUCCESS;
}
static SLresult mixCallback(SLOutputMixItf self, slMixDeviceChangeCallback cb, void *ctx) { (void)self; (void)cb; (void)ctx; return SUCCESS; }
static SLresult mixReRoute(SLOutputMixItf self, SLint32 n, SLuint32 *ids) { (void)self; (void)n; (void)ids; return FEATURE_UNSUPPORTED; }
static const struct SLOutputMixItf_ mixItf = { mixDevices, mixCallback, mixReRoute };
static void *mixInterface(Object *o, int i) { return i == I_OUTPUTMIX ? &((Mix *)o)->mix : NULL; }

// ---- audio player

typedef const struct SLPlayItf_ *const *SLPlayItf;
typedef void (*slPlayCallback)(SLPlayItf caller, void *pContext, SLuint32 event);
struct SLPlayItf_ {
    SLresult (*SetPlayState)(SLPlayItf self, SLuint32 state);
    SLresult (*GetPlayState)(SLPlayItf self, SLuint32 *pState);
    SLresult (*GetDuration)(SLPlayItf self, SLmillisecond *pMsec);
    SLresult (*GetPosition)(SLPlayItf self, SLmillisecond *pMsec);
    SLresult (*RegisterCallback)(SLPlayItf self, slPlayCallback callback, void *pContext);
    SLresult (*SetCallbackEventsMask)(SLPlayItf self, SLuint32 eventFlags);
    SLresult (*GetCallbackEventsMask)(SLPlayItf self, SLuint32 *pEventFlags);
    SLresult (*SetMarkerPosition)(SLPlayItf self, SLmillisecond mSec);
    SLresult (*ClearMarkerPosition)(SLPlayItf self);
    SLresult (*GetMarkerPosition)(SLPlayItf self, SLmillisecond *pMsec);
    SLresult (*SetPositionUpdatePeriod)(SLPlayItf self, SLmillisecond mSec);
    SLresult (*GetPositionUpdatePeriod)(SLPlayItf self, SLmillisecond *pMsec);
};

// SLBufferQueueItf and SLAndroidSimpleBufferQueueItf are the same shape: one implementation serves both.
typedef const struct QueueItf *const *SLQueueItf;
typedef void (*slQueueCallback)(SLQueueItf caller, void *pContext);
typedef struct { SLuint32 count, index; } QueueState;
struct QueueItf {
    SLresult (*Enqueue)(SLQueueItf self, const void *pBuffer, SLuint32 size);
    SLresult (*Clear)(SLQueueItf self);
    SLresult (*GetState)(SLQueueItf self, QueueState *pState);
    SLresult (*RegisterCallback)(SLQueueItf self, slQueueCallback callback, void *pContext);
};

typedef const struct SLVolumeItf_ *const *SLVolumeItf;
struct SLVolumeItf_ {
    SLresult (*SetVolumeLevel)(SLVolumeItf self, SLmillibel level);
    SLresult (*GetVolumeLevel)(SLVolumeItf self, SLmillibel *pLevel);
    SLresult (*GetMaxVolumeLevel)(SLVolumeItf self, SLmillibel *pMaxLevel);
    SLresult (*SetMute)(SLVolumeItf self, SLboolean mute);
    SLresult (*GetMute)(SLVolumeItf self, SLboolean *pMute);
    SLresult (*EnableStereoPosition)(SLVolumeItf self, SLboolean enable);
    SLresult (*IsEnabledStereoPosition)(SLVolumeItf self, SLboolean *pEnable);
    SLresult (*SetStereoPosition)(SLVolumeItf self, SLpermille stereoPosition);
    SLresult (*GetStereoPosition)(SLVolumeItf self, SLpermille *pStereoPosition);
};

typedef const struct SLAndroidConfigurationItf_ *const *SLAndroidConfigurationItf;
struct SLAndroidConfigurationItf_ {
    SLresult (*SetConfiguration)(SLAndroidConfigurationItf self, const SLchar *configKey, const void *pConfigValue, SLuint32 valueSize);
    SLresult (*GetConfiguration)(SLAndroidConfigurationItf self, const SLchar *configKey, SLuint32 *pValueSize, void *pConfigValue);
    SLresult (*AcquireJavaProxy)(SLAndroidConfigurationItf self, SLuint32 proxyType, jobject *pProxyObj);
    SLresult (*ReleaseJavaProxy)(SLAndroidConfigurationItf self, SLuint32 proxyType);
};

typedef struct Buffer { const uint8_t *data; SLuint32 size; } Buffer;

typedef struct Player {
    Object o;
    const struct SLPlayItf_ *play;
    const struct QueueItf *queue;
    const struct SLVolumeItf_ *volume;
    const struct SLAndroidConfigurationItf_ *config;
    // format
    SLuint32 rate, channels, sampleBytes, frameBytes; int32_t encoding;
    // configuration, fixed at Realize
    SLint32 streamType; SLuint32 performance;
    MotuAudio *out;
    pthread_mutex_t lock;
    SLuint32 playState;
    int64_t positionBase;      // frames played when the player last stopped
    // the queue
    Buffer *ring; SLuint32 capacity, head, count, offset, index;
    slQueueCallback queueCallback; void *queueContext;
    // play events
    slPlayCallback playCallback; void *playContext;
    SLuint32 eventMask, marker, markerSet, updatePeriod, lastUpdate, markerFired;
    int stalled;
    // volume
    SLmillibel level; SLboolean mute, stereoOn; SLpermille stereo;
    jobject proxy;
} Player;

#define PLAYER_OF(field, self) CONTAINER(Player, field, (self))

static void applyVolume(Player *p) {
    if (!p->out) return;
    float gain = p->mute ? 0.f : powf(10.f, (float)p->level / 2000.f);
    float left = gain, right = gain;
    if (p->stereoOn && p->channels <= 2) {
        float pan = p->stereo / 1000.f; // -1 left .. +1 right
        if (pan > 0) left *= 1.f - pan; else right *= 1.f + pan;
    }
    motu_audio_volume(p->out, left, right);
}

/** The track asks for [frames]: taken from the queued buffers in order; each buffer taken whole is handed back. */
static int32_t playerPull(void *context, void *buffer, int32_t frames) {
    Player *p = context;
    uint8_t *to = buffer;
    size_t want = (size_t)frames * p->frameBytes, got = 0;
    SLuint32 done = 0;
    pthread_mutex_lock(&p->lock);
    while (got < want && p->count > 0) {
        Buffer *b = &p->ring[p->head];
        size_t n = b->size - p->offset;
        if (n > want - got) n = want - got;
        memcpy(to + got, b->data + p->offset, n);
        got += n; p->offset += n;
        if (p->offset >= b->size) { p->head = (p->head + 1) % p->capacity; p->count--; p->offset = 0; p->index++; done++; }
    }
    int stalledNow = got < want;
    int stallEvent = stalledNow && !p->stalled && (p->eventMask & EVENT_HEADSTALLED);
    int movingEvent = !stalledNow && p->stalled && (p->eventMask & EVENT_HEADMOVING);
    p->stalled = stalledNow;
    slQueueCallback cb = p->queueCallback; void *ctx = p->queueContext;
    pthread_mutex_unlock(&p->lock);
    // The app's callbacks run unlocked: they enqueue the next buffer, as on a device.
    if (done && p->index <= 3) AUDIO_TRACE("OpenSL ES: player %p hands back %u buffer(s) to %p", (void *)p, done, (void *)cb);
    for (SLuint32 i = 0; i < done && cb; i++) cb((SLQueueItf)&p->queue, ctx);
    if (p->playCallback) {
        if (stallEvent) p->playCallback((SLPlayItf)&p->play, p->playContext, EVENT_HEADSTALLED);
        if (movingEvent) p->playCallback((SLPlayItf)&p->play, p->playContext, EVENT_HEADMOVING);
        if (p->eventMask & (EVENT_HEADATMARKER | EVENT_HEADATNEWPOS)) {
            int64_t played;
            motu_audio_position(p->out, &played, NULL, NULL, NULL);
            SLmillisecond ms = (SLmillisecond)((played - p->positionBase) * 1000 / p->rate);
            if ((p->eventMask & EVENT_HEADATMARKER) && p->markerSet && !p->markerFired && ms >= p->marker) {
                p->markerFired = 1;
                p->playCallback((SLPlayItf)&p->play, p->playContext, EVENT_HEADATMARKER);
            }
            if ((p->eventMask & EVENT_HEADATNEWPOS) && p->updatePeriod && ms >= p->lastUpdate + p->updatePeriod) {
                p->lastUpdate = ms - ms % p->updatePeriod;
                p->playCallback((SLPlayItf)&p->play, p->playContext, EVENT_HEADATNEWPOS);
            }
        }
    }
    return (int32_t)(got / p->frameBytes);
}

static SLresult playSetState(SLPlayItf self, SLuint32 state) {
    Player *p = PLAYER_OF(play, self);
    if (state < PLAYSTATE_STOPPED || state > PLAYSTATE_PLAYING) return PARAMETER_INVALID;
    if (state == p->playState) return SUCCESS;
    p->playState = state;
    AUDIO_TRACE("OpenSL ES: player %p SetPlayState %u", (void *)p, state);
    if (state == PLAYSTATE_PLAYING) motu_audio_play(p->out);
    else if (state == PLAYSTATE_PAUSED) motu_audio_pause(p->out);
    else {
        // Stopped: the position goes back to the start; the queued buffers stay (Clear empties them).
        motu_audio_stop(p->out, 0);
        motu_audio_position(p->out, &p->positionBase, NULL, NULL, NULL);
        p->lastUpdate = 0; p->markerFired = 0;
    }
    return SUCCESS;
}
static SLresult playGetState(SLPlayItf self, SLuint32 *s) { if (!s) return PARAMETER_INVALID; *s = PLAYER_OF(play, self)->playState; return SUCCESS; }
static SLresult playGetDuration(SLPlayItf self, SLmillisecond *ms) { (void)self; if (!ms) return PARAMETER_INVALID; *ms = 0xFFFFFFFF; /* SL_TIME_UNKNOWN */ return SUCCESS; }
static SLresult playGetPosition(SLPlayItf self, SLmillisecond *ms) {
    Player *p = PLAYER_OF(play, self);
    if (!ms) return PARAMETER_INVALID;
    int64_t played;
    motu_audio_position(p->out, &played, NULL, NULL, NULL);
    *ms = p->playState == PLAYSTATE_STOPPED ? 0 : (SLmillisecond)((played - p->positionBase) * 1000 / p->rate);
    return SUCCESS;
}
static SLresult playRegister(SLPlayItf self, slPlayCallback cb, void *ctx) { Player *p = PLAYER_OF(play, self); p->playCallback = cb; p->playContext = ctx; return SUCCESS; }
static SLresult playSetMask(SLPlayItf self, SLuint32 m) { PLAYER_OF(play, self)->eventMask = m; return SUCCESS; }
static SLresult playGetMask(SLPlayItf self, SLuint32 *m) { if (!m) return PARAMETER_INVALID; *m = PLAYER_OF(play, self)->eventMask; return SUCCESS; }
static SLresult playSetMarker(SLPlayItf self, SLmillisecond ms) { Player *p = PLAYER_OF(play, self); p->marker = ms; p->markerSet = 1; p->markerFired = 0; return SUCCESS; }
static SLresult playClearMarker(SLPlayItf self) { PLAYER_OF(play, self)->markerSet = 0; return SUCCESS; }
static SLresult playGetMarker(SLPlayItf self, SLmillisecond *ms) {
    Player *p = PLAYER_OF(play, self);
    if (!ms) return PARAMETER_INVALID;
    if (!p->markerSet) return PRECONDITIONS_VIOLATED;
    *ms = p->marker; return SUCCESS;
}
static SLresult playSetPeriod(SLPlayItf self, SLmillisecond ms) { if (ms == 0) return PARAMETER_INVALID; PLAYER_OF(play, self)->updatePeriod = ms; return SUCCESS; }
static SLresult playGetPeriod(SLPlayItf self, SLmillisecond *ms) { if (!ms) return PARAMETER_INVALID; *ms = PLAYER_OF(play, self)->updatePeriod ? PLAYER_OF(play, self)->updatePeriod : 1000; return SUCCESS; }
static const struct SLPlayItf_ playItf = { playSetState, playGetState, playGetDuration, playGetPosition, playRegister,
    playSetMask, playGetMask, playSetMarker, playClearMarker, playGetMarker, playSetPeriod, playGetPeriod };

static SLresult queueEnqueue(SLQueueItf self, const void *buffer, SLuint32 size) {
    Player *p = PLAYER_OF(queue, self);
    if (!buffer || size == 0) return PARAMETER_INVALID;
    pthread_mutex_lock(&p->lock);
    if (p->index < 3) AUDIO_TRACE("OpenSL ES: player %p Enqueue %u bytes (%u queued)", (void *)p, size, p->count);
    if (p->count == p->capacity) { pthread_mutex_unlock(&p->lock); return BUFFER_INSUFFICIENT; }
    p->ring[(p->head + p->count++) % p->capacity] = (Buffer){ buffer, size };
    pthread_mutex_unlock(&p->lock);
    return SUCCESS;
}
static SLresult queueClear(SLQueueItf self) {
    Player *p = PLAYER_OF(queue, self);
    pthread_mutex_lock(&p->lock);
    p->head = p->count = p->offset = 0;
    pthread_mutex_unlock(&p->lock);
    return SUCCESS;
}
static SLresult queueGetState(SLQueueItf self, QueueState *s) {
    Player *p = PLAYER_OF(queue, self);
    if (!s) return PARAMETER_INVALID;
    pthread_mutex_lock(&p->lock);
    *s = (QueueState){ p->count, p->index };
    pthread_mutex_unlock(&p->lock);
    return SUCCESS;
}
static SLresult queueRegister(SLQueueItf self, slQueueCallback cb, void *ctx) {
    Player *p = PLAYER_OF(queue, self);
    // As on Android: only while stopped (the callback may not change under a playing track).
    if (p->playState != PLAYSTATE_STOPPED) return PRECONDITIONS_VIOLATED;
    pthread_mutex_lock(&p->lock);
    p->queueCallback = cb; p->queueContext = ctx;
    pthread_mutex_unlock(&p->lock);
    return SUCCESS;
}
static const struct QueueItf queueItf = { queueEnqueue, queueClear, queueGetState, queueRegister };

static SLresult volSet(SLVolumeItf self, SLmillibel l) { Player *p = PLAYER_OF(volume, self); if (l > 0) return PARAMETER_INVALID; p->level = l; applyVolume(p); return SUCCESS; }
static SLresult volGet(SLVolumeItf self, SLmillibel *l) { if (!l) return PARAMETER_INVALID; *l = PLAYER_OF(volume, self)->level; return SUCCESS; }
static SLresult volMax(SLVolumeItf self, SLmillibel *l) { (void)self; if (!l) return PARAMETER_INVALID; *l = 0; return SUCCESS; }
static SLresult volSetMute(SLVolumeItf self, SLboolean m) { Player *p = PLAYER_OF(volume, self); p->mute = m; applyVolume(p); return SUCCESS; }
static SLresult volGetMute(SLVolumeItf self, SLboolean *m) { if (!m) return PARAMETER_INVALID; *m = PLAYER_OF(volume, self)->mute; return SUCCESS; }
static SLresult volEnableStereo(SLVolumeItf self, SLboolean e) { Player *p = PLAYER_OF(volume, self); p->stereoOn = e; applyVolume(p); return SUCCESS; }
static SLresult volIsStereo(SLVolumeItf self, SLboolean *e) { if (!e) return PARAMETER_INVALID; *e = PLAYER_OF(volume, self)->stereoOn; return SUCCESS; }
static SLresult volSetStereo(SLVolumeItf self, SLpermille s) {
    Player *p = PLAYER_OF(volume, self);
    if (s < -1000 || s > 1000) return PARAMETER_INVALID;
    p->stereo = s; applyVolume(p); return SUCCESS;
}
static SLresult volGetStereo(SLVolumeItf self, SLpermille *s) { if (!s) return PARAMETER_INVALID; *s = PLAYER_OF(volume, self)->stereo; return SUCCESS; }
static const struct SLVolumeItf_ volumeItf = { volSet, volGet, volMax, volSetMute, volGetMute, volEnableStereo, volIsStereo, volSetStereo, volGetStereo };

static SLresult configSet(SLAndroidConfigurationItf self, const SLchar *key, const void *value, SLuint32 size) {
    Player *p = PLAYER_OF(config, self);
    if (!key || !value) return PARAMETER_INVALID;
    if (p->o.state != UNREALIZED) return PRECONDITIONS_VIOLATED; // configuration precedes Realize
    if (!strcmp((const char *)key, "androidPlaybackStreamType") && size >= 4) { p->streamType = *(const SLint32 *)value; return SUCCESS; }
    if (!strcmp((const char *)key, "androidPerformanceMode") && size >= 4) {
        SLuint32 m = *(const SLuint32 *)value;
        if (m > PERFORMANCE_POWER_SAVING) return PARAMETER_INVALID;
        p->performance = m; return SUCCESS;
    }
    return PARAMETER_INVALID;
}
static SLresult configGet(SLAndroidConfigurationItf self, const SLchar *key, SLuint32 *size, void *value) {
    Player *p = PLAYER_OF(config, self);
    if (!key || !size) return PARAMETER_INVALID;
    const void *v = NULL;
    if (!strcmp((const char *)key, "androidPlaybackStreamType")) v = &p->streamType;
    else if (!strcmp((const char *)key, "androidPerformanceMode")) v = &p->performance;
    else return PARAMETER_INVALID;
    if (!value) { *size = 4; return SUCCESS; }
    if (*size < 4) return BUFFER_INSUFFICIENT;
    memcpy(value, v, 4); *size = 4;
    return SUCCESS;
}
/** SL_ANDROID_JAVA_PROXY_ROUTING: the player's AudioTrack itself, as Android hands it (an AudioRouting). */
static SLresult configAcquire(SLAndroidConfigurationItf self, SLuint32 type, jobject *out) {
    Player *p = PLAYER_OF(config, self);
    if (!out || type != 1) return PARAMETER_INVALID;
    if (p->o.state != REALIZED || !p->out) return PRECONDITIONS_VIOLATED;
    JNIEnv *env = motu_env();
    if (!env) return INTERNAL_ERROR;
    if (!p->proxy) p->proxy = (*env)->NewGlobalRef(env, p->out->track);
    *out = p->proxy;
    return SUCCESS;
}
static SLresult configRelease(SLAndroidConfigurationItf self, SLuint32 type) {
    Player *p = PLAYER_OF(config, self);
    if (type != 1) return PARAMETER_INVALID;
    JNIEnv *env = motu_env();
    if (p->proxy && env) { (*env)->DeleteGlobalRef(env, p->proxy); p->proxy = NULL; }
    return SUCCESS;
}
static const struct SLAndroidConfigurationItf_ configItf = { configSet, configGet, configAcquire, configRelease };

static void *playerInterface(Object *o, int i) {
    Player *p = (Player *)o;
    switch (i) {
    case I_PLAY: return &p->play;
    case I_BUFFERQUEUE: case I_ANDROIDSIMPLEBUFFERQUEUE: return &p->queue;
    case I_VOLUME: return &p->volume;
    case I_ANDROIDCONFIGURATION: return &p->config;
    default: return NULL;
    }
}

static SLresult playerRealize(Object *o) {
    Player *p = (Player *)o;
    int lowLatency = p->performance == PERFORMANCE_LATENCY || p->performance == PERFORMANCE_LATENCY_EFFECTS;
    int32_t burst = lowLatency ? (int32_t)p->rate / 250 : (int32_t)p->rate / 100;
    p->out = motu_audio_open("OpenSL ES", (int32_t)p->rate, (int32_t)p->channels, p->encoding, (int32_t)p->sampleBytes,
                             burst, burst * 2, lowLatency, playerPull, p);
    if (!p->out) return CONTENT_UNSUPPORTED; // the app's Android refused the format
    applyVolume(p);
    return SUCCESS;
}

static void playerDestroy(Object *o) {
    Player *p = (Player *)o;
    if (p->out) motu_audio_close(p->out);
    JNIEnv *env = motu_env();
    if (p->proxy && env) (*env)->DeleteGlobalRef(env, p->proxy);
    pthread_mutex_destroy(&p->lock);
    free(p->ring);
}

// ---- engine

typedef const struct SLEngineItf_ *const *SLEngineItf;
typedef struct { void *pLocator; void *pFormat; } SLDataSource, SLDataSink;
typedef struct { SLuint32 locatorType; SLuint32 numBuffers; } QueueLocator;
typedef struct { SLuint32 locatorType; SLObjectItf outputMix; } MixLocator;
typedef struct { SLuint32 formatType, numChannels, samplesPerSec, bitsPerSample, containerSize, channelMask, endianness, representation; } PcmFormat;

#define CREATE_ARGS SLuint32 numInterfaces, const SLInterfaceID *ids, const SLboolean *required
struct SLEngineItf_ {
    SLresult (*CreateLEDDevice)(SLEngineItf self, SLObjectItf *pDevice, SLuint32 deviceID, CREATE_ARGS);
    SLresult (*CreateVibraDevice)(SLEngineItf self, SLObjectItf *pDevice, SLuint32 deviceID, CREATE_ARGS);
    SLresult (*CreateAudioPlayer)(SLEngineItf self, SLObjectItf *pPlayer, SLDataSource *src, SLDataSink *snk, CREATE_ARGS);
    SLresult (*CreateAudioRecorder)(SLEngineItf self, SLObjectItf *pRecorder, SLDataSource *src, SLDataSink *snk, CREATE_ARGS);
    SLresult (*CreateMidiPlayer)(SLEngineItf self, SLObjectItf *pPlayer, SLDataSource *midi, SLDataSource *bank, SLDataSink *out,
                                 SLDataSink *vibra, SLDataSink *led, CREATE_ARGS);
    SLresult (*CreateListener)(SLEngineItf self, SLObjectItf *pListener, CREATE_ARGS);
    SLresult (*Create3DGroup)(SLEngineItf self, SLObjectItf *pGroup, CREATE_ARGS);
    SLresult (*CreateOutputMix)(SLEngineItf self, SLObjectItf *pMix, CREATE_ARGS);
    SLresult (*CreateMetadataExtractor)(SLEngineItf self, SLObjectItf *pExtractor, SLDataSource *src, CREATE_ARGS);
    SLresult (*CreateExtensionObject)(SLEngineItf self, SLObjectItf *pObject, void *params, SLuint32 objectID, CREATE_ARGS);
    SLresult (*QueryNumSupportedInterfaces)(SLEngineItf self, SLuint32 objectID, SLuint32 *pNum);
    SLresult (*QuerySupportedInterfaces)(SLEngineItf self, SLuint32 objectID, SLuint32 index, SLInterfaceID *pId);
    SLresult (*QueryNumSupportedExtensions)(SLEngineItf self, SLuint32 *pNum);
    SLresult (*QuerySupportedExtension)(SLEngineItf self, SLuint32 index, SLchar *pName, SLint16 *pLength);
    SLresult (*IsExtensionSupported)(SLEngineItf self, const SLchar *pName, SLboolean *pSupported);
};
typedef struct Engine { Object o; const struct SLEngineItf_ *engine; } Engine;

static SLresult refuse(const char *what, SLresult result) { motu_audio_refused("OpenSL ES", what); return result; }

static SLresult engLed(SLEngineItf self, SLObjectItf *out, SLuint32 id, CREATE_ARGS) {
    (void)self; (void)out; (void)id; (void)numInterfaces; (void)ids; (void)required;
    return refuse("the app created an LED device: there is none (SL_RESULT_FEATURE_UNSUPPORTED)", FEATURE_UNSUPPORTED);
}
static SLresult engVibra(SLEngineItf self, SLObjectItf *out, SLuint32 id, CREATE_ARGS) {
    (void)self; (void)out; (void)id; (void)numInterfaces; (void)ids; (void)required;
    return refuse("the app created a vibra device: Android's OpenSL ES has none (SL_RESULT_FEATURE_UNSUPPORTED)", FEATURE_UNSUPPORTED);
}

static const int playerImplicit[] = { I_OBJECT, I_DYNAMICINTERFACEMANAGEMENT, I_PLAY, -1 };
static const int playerHas[] = { I_PLAY, I_BUFFERQUEUE, I_ANDROIDSIMPLEBUFFERQUEUE, I_VOLUME, I_ANDROIDCONFIGURATION, -1 };

static SLresult engPlayer(SLEngineItf self, SLObjectItf *out, SLDataSource *src, SLDataSink *snk, CREATE_ARGS) {
    (void)self;
    if (!out || !src || !src->pLocator || !snk || !snk->pLocator) return PARAMETER_INVALID;
    *out = NULL;
    SLuint32 loc = *(SLuint32 *)src->pLocator;
    AUDIO_TRACE("OpenSL ES: CreateAudioPlayer locator %#x format %#x, %u interfaces", loc,
                src->pFormat ? *(SLuint32 *)src->pFormat : 0, numInterfaces);
    if (loc == LOC_URI || loc == LOC_ANDROIDFD)
        return refuse("the app created a player that decodes a file or URI: motu answers PCM buffer queues only (SL_RESULT_CONTENT_UNSUPPORTED)", CONTENT_UNSUPPORTED);
    if (loc == LOC_ANDROIDBUFFERQUEUE)
        return refuse("the app created a player for an MPEG-2 TS buffer queue: motu answers PCM buffer queues only (SL_RESULT_CONTENT_UNSUPPORTED)", CONTENT_UNSUPPORTED);
    if (loc != LOC_BUFFERQUEUE && loc != LOC_ANDROIDSIMPLEBUFFERQUEUE) return PARAMETER_INVALID;
    if (*(SLuint32 *)snk->pLocator != LOC_OUTPUTMIX) return PARAMETER_INVALID;
    SLuint32 buffers = ((QueueLocator *)src->pLocator)->numBuffers;
    PcmFormat *f = src->pFormat;
    if (!f || buffers == 0) return PARAMETER_INVALID;
    if (f->formatType != FORMAT_PCM && f->formatType != FORMAT_PCM_EX)
        return refuse("the app created a player for compressed data: motu answers PCM only (SL_RESULT_CONTENT_UNSUPPORTED)", CONTENT_UNSUPPORTED);
    if (f->numChannels < 1 || f->numChannels > 8) return CONTENT_UNSUPPORTED;
    SLuint32 representation = f->formatType == FORMAT_PCM_EX ? f->representation
        : f->bitsPerSample == 8 ? REPRESENTATION_UNSIGNED : REPRESENTATION_SIGNED;
    int32_t encoding; SLuint32 bytes;
    if (f->bitsPerSample == 8 && representation == REPRESENTATION_UNSIGNED) { encoding = MOTU_PCM_8; bytes = 1; }
    else if (f->bitsPerSample == 16 && representation == REPRESENTATION_SIGNED) { encoding = MOTU_PCM_16; bytes = 2; }
    else if (f->bitsPerSample == 24 && representation == REPRESENTATION_SIGNED) { encoding = MOTU_PCM_24; bytes = 3; }
    else if (f->bitsPerSample == 32 && representation == REPRESENTATION_SIGNED) { encoding = MOTU_PCM_32; bytes = 4; }
    else if (f->bitsPerSample == 32 && representation == REPRESENTATION_FLOAT) { encoding = MOTU_PCM_FLOAT; bytes = 4; }
    else return CONTENT_UNSUPPORTED;
    if (f->containerSize && f->containerSize != f->bitsPerSample) return CONTENT_UNSUPPORTED;
    // PCM rates are milliHertz in SLDataFormat_PCM, and in SLAndroidDataFormat_PCM_EX as well.
    SLuint32 rate = f->samplesPerSec / 1000;
    if (rate < 4000 || rate > 192000) return CONTENT_UNSUPPORTED;
    Player *p = (Player *)newObject(sizeof(Player), OBJECTID_AUDIOPLAYER);
    if (!p) return MEMORY_FAILURE;
    SLresult r = expose(&p->o, "an audio player", playerImplicit, playerHas, numInterfaces, ids, required);
    if (r != SUCCESS) { free(p); return r; }
    p->o.interface = playerInterface; p->o.realize = playerRealize; p->o.destroy = playerDestroy;
    p->play = &playItf; p->queue = &queueItf; p->volume = &volumeItf; p->config = &configItf;
    p->rate = rate; p->channels = f->numChannels; p->sampleBytes = bytes; p->frameBytes = bytes * f->numChannels; p->encoding = encoding;
    p->streamType = 3 /* SL_ANDROID_STREAM_MEDIA */; p->performance = PERFORMANCE_LATENCY;
    p->playState = PLAYSTATE_STOPPED;
    p->capacity = buffers;
    p->ring = calloc(buffers, sizeof(Buffer));
    pthread_mutex_init(&p->lock, NULL);
    *out = (SLObjectItf)&p->o.itf;
    return SUCCESS;
}

static SLresult engRecorder(SLEngineItf self, SLObjectItf *out, SLDataSource *src, SLDataSink *snk, CREATE_ARGS) {
    (void)self; (void)out; (void)src; (void)snk; (void)numInterfaces; (void)ids; (void)required;
    return refuse("the app created an audio recorder (the microphone): motu does not answer audio input yet (SL_RESULT_CONTENT_UNSUPPORTED)", CONTENT_UNSUPPORTED);
}
static SLresult engMidi(SLEngineItf self, SLObjectItf *out, SLDataSource *midi, SLDataSource *bank, SLDataSink *o, SLDataSink *v, SLDataSink *l, CREATE_ARGS) {
    (void)self; (void)out; (void)midi; (void)bank; (void)o; (void)v; (void)l; (void)numInterfaces; (void)ids; (void)required;
    return refuse("the app created a MIDI player: Android's OpenSL ES has none (SL_RESULT_FEATURE_UNSUPPORTED)", FEATURE_UNSUPPORTED);
}
static SLresult engListener(SLEngineItf self, SLObjectItf *out, CREATE_ARGS) {
    (void)self; (void)out; (void)numInterfaces; (void)ids; (void)required;
    return refuse("the app created a 3D listener: Android's OpenSL ES has none (SL_RESULT_FEATURE_UNSUPPORTED)", FEATURE_UNSUPPORTED);
}
static SLresult eng3D(SLEngineItf self, SLObjectItf *out, CREATE_ARGS) {
    (void)self; (void)out; (void)numInterfaces; (void)ids; (void)required;
    return refuse("the app created a 3D group: Android's OpenSL ES has none (SL_RESULT_FEATURE_UNSUPPORTED)", FEATURE_UNSUPPORTED);
}

static const int mixImplicit[] = { I_OBJECT, I_DYNAMICINTERFACEMANAGEMENT, I_OUTPUTMIX, -1 };
static const int mixHas[] = { I_OUTPUTMIX, -1 };
static SLresult engMix(SLEngineItf self, SLObjectItf *out, CREATE_ARGS) {
    (void)self;
    if (!out) return PARAMETER_INVALID;
    *out = NULL;
    Mix *m = (Mix *)newObject(sizeof(Mix), OBJECTID_OUTPUTMIX);
    if (!m) return MEMORY_FAILURE;
    SLresult r = expose(&m->o, "the output mix", mixImplicit, mixHas, numInterfaces, ids, required);
    if (r != SUCCESS) { free(m); return r; }
    m->o.interface = mixInterface;
    m->mix = &mixItf;
    *out = (SLObjectItf)&m->o.itf;
    return SUCCESS;
}
static SLresult engExtractor(SLEngineItf self, SLObjectItf *out, SLDataSource *src, CREATE_ARGS) {
    (void)self; (void)out; (void)src; (void)numInterfaces; (void)ids; (void)required;
    return refuse("the app created a metadata extractor: motu does not decode media (SL_RESULT_FEATURE_UNSUPPORTED)", FEATURE_UNSUPPORTED);
}
static SLresult engExtension(SLEngineItf self, SLObjectItf *out, void *params, SLuint32 id, CREATE_ARGS) {
    (void)self; (void)out; (void)params; (void)id; (void)numInterfaces; (void)ids; (void)required;
    return FEATURE_UNSUPPORTED;
}

static const int *supported(SLuint32 objectID) {
    static const int engine[] = { I_OBJECT, I_DYNAMICINTERFACEMANAGEMENT, I_ENGINE, -1 };
    static const int player[] = { I_OBJECT, I_DYNAMICINTERFACEMANAGEMENT, I_PLAY, I_BUFFERQUEUE, I_ANDROIDSIMPLEBUFFERQUEUE,
                                  I_VOLUME, I_ANDROIDCONFIGURATION, -1 };
    static const int mix[] = { I_OBJECT, I_DYNAMICINTERFACEMANAGEMENT, I_OUTPUTMIX, -1 };
    switch (objectID) {
    case OBJECTID_ENGINE: return engine;
    case OBJECTID_AUDIOPLAYER: return player;
    case OBJECTID_OUTPUTMIX: return mix;
    default: return NULL;
    }
}
static SLresult engQueryNum(SLEngineItf self, SLuint32 objectID, SLuint32 *n) {
    (void)self;
    const int *s = supported(objectID);
    if (!n) return PARAMETER_INVALID;
    if (!s) { *n = 0; return FEATURE_UNSUPPORTED; }
    *n = 0; while (s[*n] >= 0) (*n)++;
    return SUCCESS;
}
static SLresult engQuery(SLEngineItf self, SLuint32 objectID, SLuint32 index, SLInterfaceID *id) {
    SLuint32 n;
    SLresult r = engQueryNum(self, objectID, &n);
    if (r != SUCCESS) return r;
    if (!id || index >= n) return PARAMETER_INVALID;
    *id = &iidValues[supported(objectID)[index]];
    return SUCCESS;
}
static SLresult engNumExt(SLEngineItf self, SLuint32 *n) { (void)self; if (!n) return PARAMETER_INVALID; *n = 0; return SUCCESS; }
static SLresult engExt(SLEngineItf self, SLuint32 i, SLchar *name, SLint16 *len) { (void)self; (void)i; (void)name; (void)len; return PARAMETER_INVALID; }
static SLresult engIsExt(SLEngineItf self, const SLchar *name, SLboolean *s) { (void)self; if (!name || !s) return PARAMETER_INVALID; *s = 0; return SUCCESS; }
static const struct SLEngineItf_ engineItf = { engLed, engVibra, engPlayer, engRecorder, engMidi, engListener, eng3D, engMix,
    engExtractor, engExtension, engQueryNum, engQuery, engNumExt, engExt, engIsExt };
static void *engineInterface(Object *o, int i) { return i == I_ENGINE ? &((Engine *)o)->engine : NULL; }

/** Android has one engine per process: a second slCreateEngine fails while the first lives. */
static Engine *theEngine;
static void engineDestroy(Object *o) { if ((Engine *)o == theEngine) theEngine = NULL; }

static const int engineImplicit[] = { I_OBJECT, I_DYNAMICINTERFACEMANAGEMENT, I_ENGINE, I_ENGINECAPABILITIES, I_AUDIOIODEVICECAPABILITIES, -1 };
static const int engineHas[] = { I_ENGINE, -1 };

SLresult slCreateEngine(SLObjectItf *out, SLuint32 numOptions, const void *options, CREATE_ARGS) {
    (void)numOptions; (void)options;
    if (!out) return PARAMETER_INVALID;
    *out = NULL;
    AUDIO_TRACE("OpenSL ES: slCreateEngine (%u interfaces)", numInterfaces);
    if (theEngine) return RESOURCE_ERROR;
    Engine *e = (Engine *)newObject(sizeof(Engine), OBJECTID_ENGINE);
    if (!e) return MEMORY_FAILURE;
    SLresult r = expose(&e->o, "the engine", engineImplicit, engineHas, numInterfaces, ids, required);
    if (r != SUCCESS) { free(e); return r; }
    e->o.interface = engineInterface; e->o.destroy = engineDestroy;
    e->engine = &engineItf;
    theEngine = e;
    *out = (SLObjectItf)&e->o.itf;
    return SUCCESS;
}

SLresult slQueryNumSupportedEngineInterfaces(SLuint32 *n) { if (!n) return PARAMETER_INVALID; *n = 1; return SUCCESS; }
SLresult slQuerySupportedEngineInterfaces(SLuint32 index, SLInterfaceID *id) {
    if (!id || index > 0) return PARAMETER_INVALID;
    *id = &iidValues[I_ENGINE];
    return SUCCESS;
}

NDK_EXPORT(slCreateEngine) NDK_EXPORT(slQueryNumSupportedEngineInterfaces) NDK_EXPORT(slQuerySupportedEngineInterfaces)
