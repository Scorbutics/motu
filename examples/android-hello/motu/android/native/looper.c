// ALooper: Android's native looper (libutils' Looper), on epoll and an eventfd as on Android. Its semantics
// are Android's: pollOnce returns an ident of a fd added without a callback, runs the callbacks of the others
// (a callback returning 0 removes its fd), and reports WAKE / CALLBACK / TIMEOUT / ERROR.
//
// Not joined: the main thread's ALooper and the Java main Looper. On a device they are one object; here the
// Java main Looper is Robolectric's, so ALooper_forThread on the main thread is NULL until it is prepared.
#include "ndk.h"

#include <errno.h>
#include <pthread.h>
#include <stdint.h>
#include <stdlib.h>
#include <string.h>
#include <sys/epoll.h>
#include <sys/eventfd.h>
#include <time.h>
#include <unistd.h>

enum { POLL_WAKE = -1, POLL_CALLBACK = -2, POLL_TIMEOUT = -3, POLL_ERROR = -4 };
enum { EV_INPUT = 1, EV_OUTPUT = 2, EV_ERROR = 4, EV_HANGUP = 8, EV_INVALID = 16 };
enum { PREPARE_ALLOW_NON_CALLBACKS = 1 };

typedef struct { int fd, ident, events; ALooper_callbackFunc callback; void *data; } Request;
typedef struct { Request request; int events; } Response;

struct ALooper {
    int refs, epoll, wake, allowNonCallbacks;
    pthread_mutex_t lock;
    Request *requests; int nRequests;
    Response *responses; int nResponses, next; // responses of the last poll, handed out one per pollOnce
};

static pthread_key_t current;
static pthread_once_t once = PTHREAD_ONCE_INIT;
static void dropCurrent(void *looper) { ALooper_release(looper); }
static void makeKey(void) { pthread_key_create(&current, dropCurrent); }

static ALooper *create(int allowNonCallbacks) {
    ALooper *l = calloc(1, sizeof *l);
    l->refs = 1;
    l->allowNonCallbacks = allowNonCallbacks;
    pthread_mutex_init(&l->lock, NULL);
    l->epoll = epoll_create1(EPOLL_CLOEXEC);
    l->wake = eventfd(0, EFD_NONBLOCK | EFD_CLOEXEC);
    struct epoll_event ev = { .events = EPOLLIN, .data.fd = l->wake };
    epoll_ctl(l->epoll, EPOLL_CTL_ADD, l->wake, &ev);
    return l;
}

ALooper *ALooper_forThread(void) {
    pthread_once(&once, makeKey);
    return pthread_getspecific(current);
}

ALooper *ALooper_prepare(int opts) {
    ALooper *l = ALooper_forThread();
    if (!l) { l = create(opts & PREPARE_ALLOW_NON_CALLBACKS); pthread_setspecific(current, l); }
    return l;
}

void ALooper_acquire(ALooper *l) { __atomic_add_fetch(&l->refs, 1, __ATOMIC_SEQ_CST); }

void ALooper_release(ALooper *l) {
    if (__atomic_sub_fetch(&l->refs, 1, __ATOMIC_SEQ_CST) > 0) return;
    close(l->epoll); close(l->wake);
    free(l->requests); free(l->responses);
    pthread_mutex_destroy(&l->lock);
    free(l);
}

void ALooper_wake(ALooper *l) {
    uint64_t one = 1;
    (void)!write(l->wake, &one, sizeof one);
}

static uint32_t toEpoll(int events) {
    return (events & EV_INPUT ? EPOLLIN : 0) | (events & EV_OUTPUT ? EPOLLOUT : 0);
}
static int fromEpoll(uint32_t e) {
    return (e & EPOLLIN ? EV_INPUT : 0) | (e & EPOLLOUT ? EV_OUTPUT : 0) | (e & EPOLLERR ? EV_ERROR : 0) | (e & EPOLLHUP ? EV_HANGUP : 0);
}

int ALooper_addFd(ALooper *l, int fd, int ident, int events, ALooper_callbackFunc callback, void *data) {
    if (!callback) {
        if (!l->allowNonCallbacks || ident < 0) return -1;
    } else ident = POLL_CALLBACK;
    pthread_mutex_lock(&l->lock);
    Request r = { fd, ident, events, callback, data };
    int i = 0;
    while (i < l->nRequests && l->requests[i].fd != fd) i++;
    struct epoll_event ev = { .events = toEpoll(events), .data.fd = fd };
    int ok;
    if (i < l->nRequests) { l->requests[i] = r; ok = epoll_ctl(l->epoll, EPOLL_CTL_MOD, fd, &ev) == 0; }
    else {
        ok = epoll_ctl(l->epoll, EPOLL_CTL_ADD, fd, &ev) == 0;
        if (ok) { l->requests = realloc(l->requests, sizeof(Request) * (l->nRequests + 1)); l->requests[l->nRequests++] = r; }
    }
    pthread_mutex_unlock(&l->lock);
    return ok ? 1 : -1;
}

int ALooper_removeFd(ALooper *l, int fd) {
    pthread_mutex_lock(&l->lock);
    int i = 0;
    while (i < l->nRequests && l->requests[i].fd != fd) i++;
    int found = i < l->nRequests;
    if (found) {
        l->requests[i] = l->requests[--l->nRequests];
        epoll_ctl(l->epoll, EPOLL_CTL_DEL, fd, NULL);
    }
    pthread_mutex_unlock(&l->lock);
    return found ? 1 : 0;
}

static int pollInner(ALooper *l, int timeoutMillis) {
    struct epoll_event events[16];
    l->nResponses = 0; l->next = 0;
    int n = epoll_wait(l->epoll, events, 16, timeoutMillis);
    if (n < 0) return errno == EINTR ? POLL_WAKE : POLL_ERROR;
    if (n == 0) return POLL_TIMEOUT;
    int result = POLL_WAKE;
    pthread_mutex_lock(&l->lock);
    for (int i = 0; i < n; i++) {
        int fd = events[i].data.fd;
        if (fd == l->wake) { uint64_t v; (void)!read(l->wake, &v, sizeof v); continue; }
        for (int j = 0; j < l->nRequests; j++) if (l->requests[j].fd == fd) {
            l->responses = realloc(l->responses, sizeof(Response) * (l->nResponses + 1));
            l->responses[l->nResponses++] = (Response){ l->requests[j], fromEpoll(events[i].events) };
            break;
        }
    }
    pthread_mutex_unlock(&l->lock);
    // Callbacks run outside the lock: one may add or remove fds, as on Android.
    for (int i = 0; i < l->nResponses; i++) {
        Response *r = &l->responses[i];
        if (r->request.ident != POLL_CALLBACK) continue;
        if (r->request.callback(r->request.fd, r->events, r->request.data) == 0) ALooper_removeFd(l, r->request.fd);
        result = POLL_CALLBACK;
    }
    return result;
}

int ALooper_pollOnce(int timeoutMillis, int *outFd, int *outEvents, void **outData) {
    ALooper *l = ALooper_forThread();
    if (!l) return POLL_ERROR;
    int result = 0;
    for (;;) {
        while (l->next < l->nResponses) {
            Response r = l->responses[l->next++];
            if (r.request.ident >= 0) {
                if (outFd) *outFd = r.request.fd;
                if (outEvents) *outEvents = r.events;
                if (outData) *outData = r.request.data;
                return r.request.ident;
            }
        }
        if (result != 0) {
            if (outFd) *outFd = 0;
            if (outEvents) *outEvents = 0;
            if (outData) *outData = NULL;
            return result;
        }
        result = pollInner(l, timeoutMillis);
    }
}

static int64_t nowMs(void) { struct timespec t; clock_gettime(CLOCK_MONOTONIC, &t); return t.tv_sec * 1000 + t.tv_nsec / 1000000; }

int ALooper_pollAll(int timeoutMillis, int *outFd, int *outEvents, void **outData) {
    if (timeoutMillis <= 0) {
        int r;
        do r = ALooper_pollOnce(timeoutMillis, outFd, outEvents, outData); while (r == POLL_CALLBACK);
        return r;
    }
    int64_t end = nowMs() + timeoutMillis;
    for (;;) {
        int r = ALooper_pollOnce(timeoutMillis, outFd, outEvents, outData);
        if (r != POLL_CALLBACK) return r;
        timeoutMillis = (int)(end - nowMs());
        if (timeoutMillis <= 0) return POLL_TIMEOUT;
    }
}

NDK_EXPORT(ALooper_forThread)
NDK_EXPORT(ALooper_prepare)
NDK_EXPORT(ALooper_acquire)
NDK_EXPORT(ALooper_release)
NDK_EXPORT(ALooper_wake)
NDK_EXPORT(ALooper_addFd)
NDK_EXPORT(ALooper_removeFd)
NDK_EXPORT(ALooper_pollOnce)
NDK_EXPORT(ALooper_pollAll)
