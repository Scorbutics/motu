// libEGL for an app's native code: this machine's EGL, with Android's window surfaces.
//
// Every call is the host's (Mesa / the GPU driver through glvnd): contexts, configs, pbuffers, the GL
// itself. What the host cannot take is Android's window: an ANativeWindow is a SurfaceView's buffer
// queue, not an X11 or Wayland window. So a window surface is a pbuffer of the window's size, and
// eglSwapBuffers reads the frame back and posts it into the window (ANativeWindow_lock /
// unlockAndPost, the SurfaceView's own queue) — what the GPU's buffer would be, handed to the
// compositor. Configs answer as Android's do: window-capable, with a native visual id that is an
// ANativeWindow format.
#define _GNU_SOURCE
#define EGL_NO_X11
#define MESA_EGL_NO_X11_HEADERS
#include <EGL/egl.h>
#include <EGL/eglext.h>
#include <GLES3/gl3.h>

#include <dlfcn.h>
#include <pthread.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>

#define EXPORT __attribute__((visibility("default")))

// ---- the host's EGL and GL, and motu's ANativeWindow (libmotu_android, loaded global)

static void *host_egl, *host_gl;
static pthread_once_t once = PTHREAD_ONCE_INIT;
static void open_host(void) {
    host_egl = dlopen("libEGL.so.1", RTLD_NOW | RTLD_LOCAL);
    host_gl = dlopen("libGLESv2.so.2", RTLD_NOW | RTLD_LOCAL);
    if (!host_egl) fprintf(stderr, "motu egl: no host libEGL.so.1: %s\n", dlerror());
}
static void *host(const char *name) {
    pthread_once(&once, open_host);
    void *f = host_egl ? dlsym(host_egl, name) : NULL;
    if (!f && host_egl) {
        __eglMustCastToProperFunctionPointerType (*gpa)(const char *) = dlsym(host_egl, "eglGetProcAddress");
        if (gpa) f = (void *)gpa(name);
    }
    return f;
}
static void *gl(const char *name) {
    pthread_once(&once, open_host);
    void *f = host_gl ? dlsym(host_gl, name) : NULL;
    if (!f) f = host(name);
    return f;
}
#define HOST(ret, name, params) static ret (*h)params; if (!h) h = (ret (*)params)host(#name)

typedef struct ANativeWindow ANativeWindow;
typedef struct { int32_t width, height, stride, format; void *bits; uint32_t reserved[6]; } ANativeWindow_Buffer;
static struct {
    void (*acquire)(ANativeWindow *);
    void (*release)(ANativeWindow *);
    int32_t (*width)(ANativeWindow *), (*height)(ANativeWindow *);
    int32_t (*lock)(ANativeWindow *, ANativeWindow_Buffer *, void *);
    int32_t (*post)(ANativeWindow *);
} nw;
static void native_window(void) {
    if (nw.post) return;
    nw.acquire = dlsym(RTLD_DEFAULT, "ANativeWindow_acquire");
    nw.release = dlsym(RTLD_DEFAULT, "ANativeWindow_release");
    nw.width = dlsym(RTLD_DEFAULT, "ANativeWindow_getWidth");
    nw.height = dlsym(RTLD_DEFAULT, "ANativeWindow_getHeight");
    nw.lock = dlsym(RTLD_DEFAULT, "ANativeWindow_lock");
    nw.post = dlsym(RTLD_DEFAULT, "ANativeWindow_unlockAndPost");
}

// ---- window surfaces: a pbuffer each, with the window it posts to

enum { FORMAT_RGBA_8888 = 1, FORMAT_RGBX_8888 = 2, FORMAT_RGB_565 = 4 };

typedef struct Window {
    EGLDisplay display; EGLSurface surface; ANativeWindow *window;
    int width, height; uint8_t *frame;
    struct Window *next;
} Window;
static Window *windows;
static pthread_mutex_t lock = PTHREAD_MUTEX_INITIALIZER;

static Window *find(EGLSurface s) {
    pthread_mutex_lock(&lock);
    Window *w = windows;
    while (w && w->surface != s) w = w->next;
    pthread_mutex_unlock(&lock);
    return w;
}

// An Android attribute list as the host takes it: a window is a pbuffer, Android-only keys dropped.
static EGLint *config_attribs(const EGLint *in) {
    int n = 0;
    while (in && in[n] != EGL_NONE) n += 2;
    EGLint *out = malloc(sizeof(EGLint) * (n + 3));
    int o = 0, typed = 0;
    for (int i = 0; i < n; i += 2) {
        EGLint k = in[i], v = in[i + 1];
        if (k == 0x3142 /* EGL_RECORDABLE_ANDROID */ || k == 0x3147 /* EGL_FRAMEBUFFER_TARGET_ANDROID */) continue;
        if (k == EGL_NATIVE_RENDERABLE || k == EGL_NATIVE_VISUAL_ID || k == EGL_NATIVE_VISUAL_TYPE) continue;
        if (k == EGL_SURFACE_TYPE && v != EGL_DONT_CARE) {
            typed = 1;
            if (v & EGL_WINDOW_BIT) v = (v & ~EGL_WINDOW_BIT) | EGL_PBUFFER_BIT;
        }
        out[o++] = k; out[o++] = v;
    }
    if (!typed) { out[o++] = EGL_SURFACE_TYPE; out[o++] = EGL_PBUFFER_BIT; } // EGL's default is WINDOW_BIT
    out[o] = EGL_NONE;
    return out;
}

EXPORT EGLDisplay eglGetDisplay(EGLNativeDisplayType id) {
    // Android has one display and no display server: the host's surfaceless platform, its own otherwise.
    if (id == EGL_DEFAULT_DISPLAY) {
        EGLDisplay (*platform)(EGLenum, void *, const EGLAttrib *) = host("eglGetPlatformDisplay");
        if (platform) {
            EGLDisplay d = platform(EGL_PLATFORM_SURFACELESS_MESA, EGL_DEFAULT_DISPLAY, NULL);
            if (d != EGL_NO_DISPLAY) return d;
        }
    }
    HOST(EGLDisplay, eglGetDisplay, (EGLNativeDisplayType));
    return h(id);
}

EXPORT EGLBoolean eglChooseConfig(EGLDisplay d, const EGLint *attribs, EGLConfig *configs, EGLint size, EGLint *count) {
    HOST(EGLBoolean, eglChooseConfig, (EGLDisplay, const EGLint *, EGLConfig *, EGLint, EGLint *));
    EGLint *a = config_attribs(attribs);
    EGLBoolean r = h(d, a, configs, size, count);
    free(a);
    return r;
}

EXPORT EGLBoolean eglGetConfigAttrib(EGLDisplay d, EGLConfig c, EGLint attribute, EGLint *value) {
    HOST(EGLBoolean, eglGetConfigAttrib, (EGLDisplay, EGLConfig, EGLint, EGLint *));
    if (attribute == EGL_NATIVE_VISUAL_ID) {
        // What an app hands ANativeWindow_setBuffersGeometry: the window format of this config's buffer.
        EGLint red = 0, alpha = 0;
        h(d, c, EGL_RED_SIZE, &red);
        h(d, c, EGL_ALPHA_SIZE, &alpha);
        *value = red == 5 ? FORMAT_RGB_565 : alpha ? FORMAT_RGBA_8888 : FORMAT_RGBX_8888;
        return EGL_TRUE;
    }
    EGLBoolean r = h(d, c, attribute, value);
    if (r && attribute == EGL_SURFACE_TYPE && (*value & EGL_PBUFFER_BIT)) *value |= EGL_WINDOW_BIT;
    return r;
}

static EGLSurface window_surface(EGLDisplay d, EGLConfig c, ANativeWindow *window) {
    native_window();
    if (!window || !nw.post) return EGL_NO_SURFACE;
    int width = nw.width(window), height = nw.height(window);
    if (width <= 0 || height <= 0) return EGL_NO_SURFACE;
    HOST(EGLSurface, eglCreatePbufferSurface, (EGLDisplay, EGLConfig, const EGLint *));
    const EGLint size[] = { EGL_WIDTH, width, EGL_HEIGHT, height, EGL_NONE };
    EGLSurface s = h(d, c, size);
    if (s == EGL_NO_SURFACE) return s;
    Window *w = calloc(1, sizeof *w);
    *w = (Window){ .display = d, .surface = s, .window = window, .width = width, .height = height };
    w->frame = malloc((size_t)width * height * 4);
    nw.acquire(window);
    pthread_mutex_lock(&lock);
    w->next = windows; windows = w;
    pthread_mutex_unlock(&lock);
    return s;
}

EXPORT EGLSurface eglCreateWindowSurface(EGLDisplay d, EGLConfig c, EGLNativeWindowType win, const EGLint *attribs) {
    (void)attribs; // EGL_RENDER_BUFFER / colorspace: a pbuffer is back-buffered and linear
    return window_surface(d, c, (ANativeWindow *)win);
}

EXPORT EGLSurface eglCreatePlatformWindowSurface(EGLDisplay d, EGLConfig c, void *win, const EGLAttrib *attribs) {
    (void)attribs;
    return window_surface(d, c, (ANativeWindow *)win);
}

EXPORT EGLBoolean eglDestroySurface(EGLDisplay d, EGLSurface s) {
    pthread_mutex_lock(&lock);
    Window **p = &windows, *w = NULL;
    while (*p && (*p)->surface != s) p = &(*p)->next;
    if (*p) { w = *p; *p = w->next; }
    pthread_mutex_unlock(&lock);
    if (w) { nw.release(w->window); free(w->frame); free(w); }
    HOST(EGLBoolean, eglDestroySurface, (EGLDisplay, EGLSurface));
    return h(d, s);
}

// The frame, as the window's buffer: read from the pbuffer (bottom-up) into the window's format.
EXPORT EGLBoolean eglSwapBuffers(EGLDisplay d, EGLSurface s) {
    Window *w = find(s);
    if (!w) { HOST(EGLBoolean, eglSwapBuffers, (EGLDisplay, EGLSurface)); return h(d, s); }
    static void (*readPixels)(GLint, GLint, GLsizei, GLsizei, GLenum, GLenum, void *);
    static void (*getIntegerv)(GLenum, GLint *);
    static void (*bindFramebuffer)(GLenum, GLuint);
    static void (*bindBuffer)(GLenum, GLuint);
    static void (*pixelStorei)(GLenum, GLint);
    if (!readPixels) {
        getIntegerv = gl("glGetIntegerv"); bindFramebuffer = gl("glBindFramebuffer"); bindBuffer = gl("glBindBuffer");
        pixelStorei = gl("glPixelStorei"); readPixels = gl("glReadPixels");
    }
    GLint readFb = 0, packBuffer = 0, packAlign = 4, packRow = 0;
    getIntegerv(GL_READ_FRAMEBUFFER_BINDING, &readFb);
    getIntegerv(GL_PIXEL_PACK_BUFFER_BINDING, &packBuffer);
    getIntegerv(GL_PACK_ALIGNMENT, &packAlign);
    getIntegerv(GL_PACK_ROW_LENGTH, &packRow);
    bindFramebuffer(GL_READ_FRAMEBUFFER, 0);
    if (packBuffer) bindBuffer(GL_PIXEL_PACK_BUFFER, 0);
    pixelStorei(GL_PACK_ALIGNMENT, 4);
    pixelStorei(GL_PACK_ROW_LENGTH, 0);
    readPixels(0, 0, w->width, w->height, GL_RGBA, GL_UNSIGNED_BYTE, w->frame);
    pixelStorei(GL_PACK_ROW_LENGTH, packRow);
    pixelStorei(GL_PACK_ALIGNMENT, packAlign);
    if (packBuffer) bindBuffer(GL_PIXEL_PACK_BUFFER, (GLuint)packBuffer);
    bindFramebuffer(GL_READ_FRAMEBUFFER, (GLuint)readFb);

    ANativeWindow_Buffer b;
    if (nw.lock(w->window, &b, NULL) != 0) return EGL_TRUE; // the window is gone: the frame is dropped, as on a device
    int rows = b.height < w->height ? b.height : w->height, cols = b.width < w->width ? b.width : w->width;
    for (int y = 0; y < rows; y++) {
        const uint8_t *src = w->frame + (size_t)(w->height - 1 - y) * w->width * 4;
        if (b.format == FORMAT_RGB_565) {
            uint16_t *dst = (uint16_t *)b.bits + (size_t)y * b.stride;
            for (int x = 0; x < cols; x++, src += 4)
                dst[x] = (uint16_t)(((src[0] >> 3) << 11) | ((src[1] >> 2) << 5) | (src[2] >> 3));
        } else {
            uint8_t *dst = (uint8_t *)b.bits + (size_t)y * b.stride * 4;
            memcpy(dst, src, (size_t)cols * 4);
            if (b.format == FORMAT_RGBX_8888) for (int x = 0; x < cols; x++) dst[x * 4 + 3] = 0xff;
        }
    }
    nw.post(w->window);
    return EGL_TRUE;
}

// ---- everything else is the host's, under the names glad and the NDK look for

#define FORWARD(ret, name, params, args) EXPORT ret name params { HOST(ret, name, params); return h args; }
FORWARD(EGLBoolean, eglInitialize, (EGLDisplay d, EGLint *major, EGLint *minor), (d, major, minor))
FORWARD(EGLBoolean, eglTerminate, (EGLDisplay d), (d))
FORWARD(EGLBoolean, eglGetConfigs, (EGLDisplay d, EGLConfig *c, EGLint size, EGLint *n), (d, c, size, n))
FORWARD(EGLContext, eglCreateContext, (EGLDisplay d, EGLConfig c, EGLContext share, const EGLint *a), (d, c, share, a))
FORWARD(EGLBoolean, eglDestroyContext, (EGLDisplay d, EGLContext c), (d, c))
FORWARD(EGLBoolean, eglMakeCurrent, (EGLDisplay d, EGLSurface draw, EGLSurface read, EGLContext c), (d, draw, read, c))
FORWARD(EGLContext, eglGetCurrentContext, (void), ())
FORWARD(EGLSurface, eglGetCurrentSurface, (EGLint which), (which))
FORWARD(EGLDisplay, eglGetCurrentDisplay, (void), ())
FORWARD(EGLBoolean, eglQueryContext, (EGLDisplay d, EGLContext c, EGLint a, EGLint *v), (d, c, a, v))
FORWARD(EGLBoolean, eglQuerySurface, (EGLDisplay d, EGLSurface s, EGLint a, EGLint *v), (d, s, a, v))
FORWARD(EGLBoolean, eglSurfaceAttrib, (EGLDisplay d, EGLSurface s, EGLint a, EGLint v), (d, s, a, v))
FORWARD(EGLSurface, eglCreatePbufferSurface, (EGLDisplay d, EGLConfig c, const EGLint *a), (d, c, a))
FORWARD(EGLSurface, eglCreatePixmapSurface, (EGLDisplay d, EGLConfig c, EGLNativePixmapType p, const EGLint *a), (d, c, p, a))
FORWARD(EGLSurface, eglCreatePbufferFromClientBuffer, (EGLDisplay d, EGLenum t, EGLClientBuffer b, EGLConfig c, const EGLint *a), (d, t, b, c, a))
FORWARD(EGLBoolean, eglBindTexImage, (EGLDisplay d, EGLSurface s, EGLint b), (d, s, b))
FORWARD(EGLBoolean, eglReleaseTexImage, (EGLDisplay d, EGLSurface s, EGLint b), (d, s, b))
FORWARD(EGLBoolean, eglCopyBuffers, (EGLDisplay d, EGLSurface s, EGLNativePixmapType p), (d, s, p))
FORWARD(EGLBoolean, eglSwapInterval, (EGLDisplay d, EGLint i), (d, i))
FORWARD(EGLint, eglGetError, (void), ())
FORWARD(const char *, eglQueryString, (EGLDisplay d, EGLint n), (d, n))
FORWARD(EGLBoolean, eglBindAPI, (EGLenum api), (api))
FORWARD(EGLenum, eglQueryAPI, (void), ())
FORWARD(EGLBoolean, eglWaitClient, (void), ())
FORWARD(EGLBoolean, eglWaitGL, (void), ())
FORWARD(EGLBoolean, eglWaitNative, (EGLint e), (e))
FORWARD(EGLBoolean, eglReleaseThread, (void), ())
FORWARD(EGLDisplay, eglGetPlatformDisplay, (EGLenum p, void *n, const EGLAttrib *a), (p, n, a))
FORWARD(EGLSync, eglCreateSync, (EGLDisplay d, EGLenum t, const EGLAttrib *a), (d, t, a))
FORWARD(EGLBoolean, eglDestroySync, (EGLDisplay d, EGLSync s), (d, s))
FORWARD(EGLint, eglClientWaitSync, (EGLDisplay d, EGLSync s, EGLint f, EGLTime t), (d, s, f, t))
FORWARD(EGLBoolean, eglGetSyncAttrib, (EGLDisplay d, EGLSync s, EGLint a, EGLAttrib *v), (d, s, a, v))
FORWARD(EGLBoolean, eglWaitSync, (EGLDisplay d, EGLSync s, EGLint f), (d, s, f))
FORWARD(EGLImage, eglCreateImage, (EGLDisplay d, EGLContext c, EGLenum t, EGLClientBuffer b, const EGLAttrib *a), (d, c, t, b, a))
FORWARD(EGLBoolean, eglDestroyImage, (EGLDisplay d, EGLImage i), (d, i))
FORWARD(EGLSurface, eglCreatePlatformPixmapSurface, (EGLDisplay d, EGLConfig c, void *p, const EGLAttrib *a), (d, c, p, a))

// Names asked by string get the same answers: this library's own entry points first.
EXPORT __eglMustCastToProperFunctionPointerType eglGetProcAddress(const char *name) {
    static void *self;
    if (!self) { Dl_info info; if (dladdr((void *)eglGetProcAddress, &info)) self = dlopen(info.dli_fname, RTLD_NOW | RTLD_NOLOAD); }
    if (name && !strncmp(name, "egl", 3) && self) {
        void *own = dlsym(self, name);
        if (own) return (__eglMustCastToProperFunctionPointerType)own;
    }
    HOST(__eglMustCastToProperFunctionPointerType, eglGetProcAddress, (const char *));
    return h(name);
}

// The bionic linker binds an import to `bionic_<name>` first, before the libraries in the process (one of
// which may already be this machine's libEGL): these names keep an app's EGL imports on this library.
#define BIONIC(name) extern __typeof__(name) bionic_##name __attribute__((alias(#name), visibility("default")));
BIONIC(eglGetDisplay) BIONIC(eglChooseConfig) BIONIC(eglGetConfigAttrib) BIONIC(eglCreateWindowSurface) 
BIONIC(eglCreatePlatformWindowSurface) BIONIC(eglDestroySurface) BIONIC(eglSwapBuffers) BIONIC(eglInitialize) 
BIONIC(eglTerminate) BIONIC(eglGetConfigs) BIONIC(eglCreateContext) BIONIC(eglDestroyContext) 
BIONIC(eglMakeCurrent) BIONIC(eglGetCurrentContext) BIONIC(eglGetCurrentSurface) BIONIC(eglGetCurrentDisplay) 
BIONIC(eglQueryContext) BIONIC(eglQuerySurface) BIONIC(eglSurfaceAttrib) BIONIC(eglCreatePbufferSurface) 
BIONIC(eglCreatePixmapSurface) BIONIC(eglCreatePbufferFromClientBuffer) BIONIC(eglBindTexImage) 
BIONIC(eglReleaseTexImage) BIONIC(eglCopyBuffers) BIONIC(eglSwapInterval) BIONIC(eglGetError) 
BIONIC(eglQueryString) BIONIC(eglBindAPI) BIONIC(eglQueryAPI) BIONIC(eglWaitClient) BIONIC(eglWaitGL) 
BIONIC(eglWaitNative) BIONIC(eglReleaseThread) BIONIC(eglGetPlatformDisplay) BIONIC(eglCreateSync) 
BIONIC(eglDestroySync) BIONIC(eglClientWaitSync) BIONIC(eglGetSyncAttrib) BIONIC(eglWaitSync) 
BIONIC(eglCreateImage) BIONIC(eglDestroyImage) BIONIC(eglCreatePlatformPixmapSurface) 
BIONIC(eglGetProcAddress) 
