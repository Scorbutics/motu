// AAssetManager / AAsset / AAssetDir and AConfiguration, read from the app's own AssetManager and Resources.
#define _GNU_SOURCE
#include "ndk.h"

#include <pthread.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/mman.h>
#include <unistd.h>

typedef struct AAssetManager { jobject am; struct AAssetManager *next; } AAssetManager;
typedef struct AAsset { jbyte *data; off64_t length, position; } AAsset;
typedef struct AAssetDir { char **names; int count, at; } AAssetDir;

static AAssetManager *managers;
static pthread_mutex_t managersLock = PTHREAD_MUTEX_INITIALIZER;

// One AAssetManager per Java AssetManager, for as long as the process lives — as on Android, where it is the
// Java object's own native peer.
AAssetManager *AAssetManager_fromJava(JNIEnv *env, jobject assetManager) {
    if (!assetManager) return NULL;
    pthread_mutex_lock(&managersLock);
    AAssetManager *m = managers;
    while (m && !(*env)->IsSameObject(env, m->am, assetManager)) m = m->next;
    if (!m) {
        m = calloc(1, sizeof *m);
        m->am = (*env)->NewGlobalRef(env, assetManager);
        m->next = managers;
        managers = m;
    }
    pthread_mutex_unlock(&managersLock);
    return m;
}

AAsset *AAssetManager_open(AAssetManager *mgr, const char *filename, int mode) {
    (void)mode; // every mode reads the whole asset: STREAMING and RANDOM behave the same over a buffer
    JNIEnv *env = motu_env();
    if (!env || !mgr || !filename) return NULL;
    static jmethodID read;
    if (!read) read = motu_static(env, "assetBytes", "(Landroid/content/res/AssetManager;Ljava/lang/String;)[B");
    jstring name = (*env)->NewStringUTF(env, filename);
    jbyteArray bytes = (*env)->CallStaticObjectMethod(env, motu_ndk(), read, mgr->am, name);
    (*env)->DeleteLocalRef(env, name);
    if (motu_failed(env) || !bytes) return NULL;
    AAsset *a = calloc(1, sizeof *a);
    a->length = (*env)->GetArrayLength(env, bytes);
    a->data = malloc(a->length ? a->length : 1);
    (*env)->GetByteArrayRegion(env, bytes, 0, (jsize)a->length, a->data);
    (*env)->DeleteLocalRef(env, bytes);
    return a;
}

AAssetDir *AAssetManager_openDir(AAssetManager *mgr, const char *dirName) {
    JNIEnv *env = motu_env();
    if (!env || !mgr) return NULL;
    static jmethodID list;
    if (!list) list = motu_static(env, "assetFiles", "(Landroid/content/res/AssetManager;Ljava/lang/String;)[Ljava/lang/String;");
    jstring name = (*env)->NewStringUTF(env, dirName ? dirName : "");
    jobjectArray names = (*env)->CallStaticObjectMethod(env, motu_ndk(), list, mgr->am, name);
    (*env)->DeleteLocalRef(env, name);
    if (motu_failed(env) || !names) return NULL;
    AAssetDir *d = calloc(1, sizeof *d);
    d->count = (*env)->GetArrayLength(env, names);
    d->names = calloc(d->count ? d->count : 1, sizeof(char *));
    for (int i = 0; i < d->count; i++) {
        jstring s = (*env)->GetObjectArrayElement(env, names, i);
        const char *c = (*env)->GetStringUTFChars(env, s, NULL);
        d->names[i] = strdup(c);
        (*env)->ReleaseStringUTFChars(env, s, c);
        (*env)->DeleteLocalRef(env, s);
    }
    (*env)->DeleteLocalRef(env, names);
    return d;
}

const char *AAssetDir_getNextFileName(AAssetDir *d) { return d && d->at < d->count ? d->names[d->at++] : NULL; }
void AAssetDir_rewind(AAssetDir *d) { if (d) d->at = 0; }
void AAssetDir_close(AAssetDir *d) {
    if (!d) return;
    for (int i = 0; i < d->count; i++) free(d->names[i]);
    free(d->names); free(d);
}

int AAsset_read(AAsset *a, void *buf, size_t count) {
    off64_t left = a->length - a->position;
    if (left <= 0) return 0;
    if ((off64_t)count > left) count = (size_t)left;
    memcpy(buf, a->data + a->position, count);
    a->position += count;
    return (int)count;
}

off64_t AAsset_seek64(AAsset *a, off64_t offset, int whence) {
    off64_t to = whence == SEEK_SET ? offset : whence == SEEK_CUR ? a->position + offset : whence == SEEK_END ? a->length + offset : -1;
    if (to < 0 || to > a->length) return -1;
    return a->position = to;
}
off_t AAsset_seek(AAsset *a, off_t offset, int whence) { return (off_t)AAsset_seek64(a, offset, whence); }
off_t AAsset_getLength(AAsset *a) { return (off_t)a->length; }
off64_t AAsset_getLength64(AAsset *a) { return a->length; }
off_t AAsset_getRemainingLength(AAsset *a) { return (off_t)(a->length - a->position); }
off64_t AAsset_getRemainingLength64(AAsset *a) { return a->length - a->position; }
const void *AAsset_getBuffer(AAsset *a) { return a->data; }
int AAsset_isAllocated(AAsset *a) { (void)a; return 1; }
void AAsset_close(AAsset *a) { if (a) { free(a->data); free(a); } }

// A real descriptor over the asset's bytes: an in-memory file, read from offset 0 for its whole length.
int AAsset_openFileDescriptor64(AAsset *a, off64_t *outStart, off64_t *outLength) {
    int fd = memfd_create("motu-asset", MFD_CLOEXEC);
    if (fd < 0) return -1;
    for (off64_t done = 0; done < a->length; ) {
        ssize_t w = write(fd, a->data + done, (size_t)(a->length - done));
        if (w <= 0) { close(fd); return -1; }
        done += w;
    }
    *outStart = 0; *outLength = a->length;
    return fd;
}
int AAsset_openFileDescriptor(AAsset *a, off_t *outStart, off_t *outLength) {
    off64_t s, l;
    int fd = AAsset_openFileDescriptor64(a, &s, &l);
    if (fd >= 0) { *outStart = (off_t)s; *outLength = (off_t)l; }
    return fd;
}

NDK_EXPORT(AAssetManager_fromJava)
NDK_EXPORT(AAssetManager_open)
NDK_EXPORT(AAssetManager_openDir)
NDK_EXPORT(AAssetDir_getNextFileName)
NDK_EXPORT(AAssetDir_rewind)
NDK_EXPORT(AAssetDir_close)
NDK_EXPORT(AAsset_read)
NDK_EXPORT(AAsset_seek)
NDK_EXPORT(AAsset_seek64)
NDK_EXPORT(AAsset_getLength)
NDK_EXPORT(AAsset_getLength64)
NDK_EXPORT(AAsset_getRemainingLength)
NDK_EXPORT(AAsset_getRemainingLength64)
NDK_EXPORT(AAsset_getBuffer)
NDK_EXPORT(AAsset_isAllocated)
NDK_EXPORT(AAsset_close)
NDK_EXPORT(AAsset_openFileDescriptor)
NDK_EXPORT(AAsset_openFileDescriptor64)

// ---- AConfiguration: the app's Resources configuration, in the NDK's numbering (the same as Configuration's
// fields once shifted out of their masks; Ndk.configuration does that).

typedef struct AConfiguration {
    int32_t mcc, mnc, orientation, touchscreen, density, keyboard, navigation, keysHidden, navHidden, sdkVersion,
        screenSize, screenLong, uiModeType, uiModeNight, screenWidthDp, screenHeightDp, smallestScreenWidthDp,
        layoutDirection, screenRound, wideColorGamut, hdr;
    char language[2], country[2];
} AConfiguration;
#define CONFIG_INTS 21

AConfiguration *AConfiguration_new(void) { return calloc(1, sizeof(AConfiguration)); }
void AConfiguration_delete(AConfiguration *c) { free(c); }
void AConfiguration_copy(AConfiguration *dest, AConfiguration *src) { *dest = *src; }

void AConfiguration_fromAssetManager(AConfiguration *out, AAssetManager *am) {
    JNIEnv *env = motu_env();
    if (!env || !out) return;
    static jmethodID config;
    if (!config) config = motu_static(env, "configuration", "(Landroid/content/res/AssetManager;)[I");
    jintArray a = (*env)->CallStaticObjectMethod(env, motu_ndk(), config, am ? am->am : NULL);
    if (motu_failed(env) || !a) return;
    jint v[CONFIG_INTS + 4];
    (*env)->GetIntArrayRegion(env, a, 0, CONFIG_INTS + 4, v);
    (*env)->DeleteLocalRef(env, a);
    memcpy(out, v, sizeof(int32_t) * CONFIG_INTS);
    for (int i = 0; i < 2; i++) { out->language[i] = (char)v[CONFIG_INTS + i]; out->country[i] = (char)v[CONFIG_INTS + 2 + i]; }
}

#define GETTER(field, Name) int32_t AConfiguration_get##Name(AConfiguration *c) { return c->field; } NDK_EXPORT(AConfiguration_get##Name)
#define SETTER(field, Name) void AConfiguration_set##Name(AConfiguration *c, int32_t v) { c->field = v; } NDK_EXPORT(AConfiguration_set##Name)
#define FIELD(field, Name) GETTER(field, Name) SETTER(field, Name)
FIELD(mcc, Mcc) FIELD(mnc, Mnc) FIELD(orientation, Orientation) FIELD(touchscreen, Touchscreen) FIELD(density, Density)
FIELD(keyboard, Keyboard) FIELD(navigation, Navigation) FIELD(keysHidden, KeysHidden) FIELD(navHidden, NavHidden)
FIELD(sdkVersion, SdkVersion) FIELD(screenSize, ScreenSize) FIELD(screenLong, ScreenLong) FIELD(uiModeType, UiModeType)
FIELD(uiModeNight, UiModeNight) FIELD(screenWidthDp, ScreenWidthDp) FIELD(screenHeightDp, ScreenHeightDp)
FIELD(smallestScreenWidthDp, SmallestScreenWidthDp) FIELD(layoutDirection, LayoutDirection) FIELD(screenRound, ScreenRound)

void AConfiguration_getLanguage(AConfiguration *c, char *out) { out[0] = c->language[0]; out[1] = c->language[1]; }
void AConfiguration_getCountry(AConfiguration *c, char *out) { out[0] = c->country[0]; out[1] = c->country[1]; }
void AConfiguration_setLanguage(AConfiguration *c, const char *in) { c->language[0] = in ? in[0] : 0; c->language[1] = in && in[0] ? in[1] : 0; }
void AConfiguration_setCountry(AConfiguration *c, const char *in) { c->country[0] = in ? in[0] : 0; c->country[1] = in && in[0] ? in[1] : 0; }

NDK_EXPORT(AConfiguration_new)
NDK_EXPORT(AConfiguration_delete)
NDK_EXPORT(AConfiguration_copy)
NDK_EXPORT(AConfiguration_fromAssetManager)
NDK_EXPORT(AConfiguration_getLanguage)
NDK_EXPORT(AConfiguration_getCountry)
NDK_EXPORT(AConfiguration_setLanguage)
NDK_EXPORT(AConfiguration_setCountry)
