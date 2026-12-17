// bionic's ABI where glibc's differs (native/abi.c, abi_posix.c), called as an app built with the NDK calls it.
// Each check is one that comes out wrong, or writes past the app's object, when the call reaches glibc as is:
// objects sit before a canary that must survive.
#include <android/api-level.h>
#include <dirent.h>
#include <errno.h>
#include <fcntl.h>
#include <fnmatch.h>
#include <glob.h>
#include <jni.h>
#include <langinfo.h>
#include <libgen.h>
#include <malloc.h>
#include <netdb.h>
#include <netinet/in.h>
#include <arpa/inet.h>
#include <pthread.h>
#include <regex.h>
#include <semaphore.h>
#include <setjmp.h>
#include <signal.h>
#include <spawn.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/system_properties.h>
#include <sys/wait.h>
#include <termios.h>
#include <time.h>
#include <unistd.h>

#define CANARY 0x5a
static int intact(const unsigned char *c, size_t n) { for (size_t i = 0; i < n; i++) if (c[i] != CANARY) return 0; return 1; }
static jstring out(JNIEnv *env, const char *s) { return (*env)->NewStringUTF(env, s); }

// ---- signals -------------------------------------------------------------------------------------------------

static volatile int usr2Blocked = -1;
static void onUsr1(int sig) {
    (void)sig;
    sigset_t now;
    pthread_sigmask(SIG_BLOCK, NULL, &now);
    usr2Blocked = sigismember(&now, SIGUSR2);
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_signals(JNIEnv *env, jclass c) {
    (void)c;
    struct { sigset_t set; unsigned char canary[128]; } s;
    memset(s.canary, CANARY, sizeof s.canary);
    sigfillset(&s.set);
    int filled = sigismember(&s.set, SIGTERM) == 1 && sigismember(&s.set, 64) == 1;
    sigemptyset(&s.set);
    int emptied = sigismember(&s.set, SIGTERM) == 0;
    int setCanary = intact(s.canary, sizeof s.canary);

    // A handler that asked for SIGUSR2 blocked while it runs has it blocked.
    struct sigaction act, old;
    memset(&act, 0, sizeof act);
    act.sa_handler = onUsr1;
    sigemptyset(&act.sa_mask);
    sigaddset(&act.sa_mask, SIGUSR2);
    sigaction(SIGUSR1, &act, &old);
    struct sigaction now;
    sigaction(SIGUSR1, NULL, &now);
    int reported = sigismember(&now.sa_mask, SIGUSR2);
    raise(SIGUSR1);
    sigaction(SIGUSR1, &old, NULL);

    // The 64 variants.
    sigset64_t b, cur;
    sigemptyset64(&b);
    sigaddset64(&b, SIGUSR2);
    sigprocmask64(SIG_BLOCK, &b, NULL);
    sigprocmask64(SIG_BLOCK, NULL, &cur);
    int blocked64 = sigismember64(&cur, SIGUSR2);
    sigprocmask64(SIG_UNBLOCK, &b, NULL);

    // sigsetjmp saves the mask in the app's sigjmp_buf, and siglongjmp puts it back.
    struct { sigjmp_buf env; unsigned char canary[128]; } j;
    memset(j.canary, CANARY, sizeof j.canary);
    volatile int jumped = 0;
    if (sigsetjmp(j.env, 1) == 0) {
        sigset_t u;
        sigemptyset(&u);
        sigaddset(&u, SIGUSR2);
        sigprocmask(SIG_BLOCK, &u, NULL);
        siglongjmp(j.env, 1);
    } else jumped = 1;
    sigset_t after;
    sigprocmask(SIG_BLOCK, NULL, &after);

    char r[200];
    snprintf(r, sizeof r, "filled=%d emptied=%d canary=%d reported=%d inHandler=%d blocked64=%d jumped=%d restored=%d jumpCanary=%d",
             filled, emptied, setCanary, reported, usr2Blocked, blocked64, jumped, sigismember(&after, SIGUSR2) == 0,
             intact(j.canary, sizeof j.canary));
    return out(env, r);
}

// ---- pthread objects -----------------------------------------------------------------------------------------

static void *nothing(void *p) { return p; }

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_pthreads(JNIEnv *env, jclass c) {
    (void)c;
    pthread_attr_t attr;
    pthread_attr_init(&attr);
    pthread_attr_setguardsize(&attr, 8192);
    size_t guard = 0;
    pthread_attr_getguardsize(&attr, &guard);
    pthread_attr_setinheritsched(&attr, PTHREAD_EXPLICIT_SCHED);
    int inherit = -1;
    pthread_attr_getinheritsched(&attr, &inherit);
    pthread_attr_setschedpolicy(&attr, SCHED_OTHER);
    pthread_t t;
    void *back = NULL;
    int created = pthread_create(&t, &attr, nothing, (void *)42) == 0 && pthread_join(t, &back) == 0 && back == (void *)42;
    pthread_attr_destroy(&attr);

    pthread_mutexattr_t ma;
    pthread_mutexattr_init(&ma);
    pthread_mutexattr_settype(&ma, PTHREAD_MUTEX_RECURSIVE);
    int type = -1;
    pthread_mutexattr_gettype(&ma, &type);
    pthread_mutex_t m;
    pthread_mutex_init(&m, &ma);
    int twice = pthread_mutex_lock(&m) == 0 && pthread_mutex_lock(&m) == 0;
    pthread_mutex_unlock(&m);
    pthread_mutex_unlock(&m);
    pthread_mutex_destroy(&m);
    pthread_mutexattr_destroy(&ma);

    static pthread_mutex_t still = PTHREAD_MUTEX_INITIALIZER;
    struct timespec soon;
    clock_gettime(CLOCK_REALTIME, &soon);
    soon.tv_sec += 1;
    int timed = pthread_mutex_timedlock(&still, &soon);
    if (timed == 0) pthread_mutex_unlock(&still);

    static pthread_rwlock_t rw = PTHREAD_RWLOCK_INITIALIZER;
    int tryrd = pthread_rwlock_tryrdlock(&rw);
    int trywr = pthread_rwlock_trywrlock(&rw);
    pthread_rwlock_unlock(&rw);

    sem_t s;
    sem_init(&s, 0, 3);
    int value = -1;
    sem_getvalue(&s, &value);
    sem_destroy(&s);

    pthread_condattr_t ca;
    pthread_condattr_init(&ca);
    pthread_condattr_setclock(&ca, CLOCK_MONOTONIC);
    clockid_t clock = -1;
    pthread_condattr_getclock(&ca, &clock);
    pthread_condattr_destroy(&ca);

    pthread_rwlockattr_t ra;
    pthread_rwlockattr_init(&ra);
    pthread_rwlockattr_setkind_np(&ra, PTHREAD_RWLOCK_PREFER_WRITER_NONRECURSIVE_NP);
    int kind = -1;
    pthread_rwlockattr_getkind_np(&ra, &kind);

    char r[200];
    snprintf(r, sizeof r, "guard=%zu inherit=%d created=%d type=%d twice=%d timed=%d tryrd=%d trywr=%d sem=%d clock=%d kind=%d",
             guard, inherit, created, type, twice, timed, tryrd, trywr, value, (int)clock, kind);
    return out(env, r);
}

// ---- regex, glob, fnmatch, libgen, stdio, pathconf, nl_langinfo, mallinfo ---------------------------------

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_posix(JNIEnv *env, jclass c, jstring dirName) {
    (void)c;
    char r[600], *w = r;
    w += sprintf(w, "fnmatch=%d,%d", fnmatch("a/*", "a/b/c", FNM_PATHNAME), fnmatch("a\\*", "a*", FNM_NOESCAPE));

    struct { regex_t re; unsigned char canary[64]; } re;
    memset(re.canary, CANARY, sizeof re.canary);
    regmatch_t m[3];
    int comp = regcomp(&re.re, "([a-z]+)-([0-9]+)", REG_EXTENDED);
    int exec = regexec(&re.re, "id: abc-42!", 3, m, 0);
    w += sprintf(w, " regex=%d,%d nsub=%zu m=%d-%d,%d-%d,%d-%d", comp, exec, re.re.re_nsub,
                 (int)m[0].rm_so, (int)m[0].rm_eo, (int)m[1].rm_so, (int)m[1].rm_eo, (int)m[2].rm_so, (int)m[2].rm_eo);
    regfree(&re.re);
    regex_t nl;
    regcomp(&nl, "^b", REG_NEWLINE | REG_NOSUB);
    w += sprintf(w, " newline=%d regexCanary=%d", regexec(&nl, "a\nb", 0, NULL, 0), intact(re.canary, sizeof re.canary));
    regfree(&nl);

    const char *dir = (*env)->GetStringUTFChars(env, dirName, NULL);
    char path[512];
    const char *names[] = { "a.txt", "b.txt", "c.log" };
    for (int i = 0; i < 3; i++) { snprintf(path, sizeof path, "%s/%s", dir, names[i]); close(open(path, O_CREAT | O_WRONLY, 0600)); }
    struct { glob_t g; unsigned char canary[64]; } g;
    memset(&g.g, 0, sizeof g.g);
    memset(g.canary, CANARY, sizeof g.canary);
    snprintf(path, sizeof path, "%s/*.txt", dir);
    int found = glob(path, 0, NULL, &g.g);
    w += sprintf(w, " glob=%d,%zu,%s", found, g.g.gl_pathc, basename(g.g.gl_pathv[0])); // one buffer: one call each
    w += sprintf(w, ",%s", basename(g.g.gl_pathv[1]));
    globfree(&g.g);
    snprintf(path, sizeof path, "%s/*.none", dir);
    w += sprintf(w, " nomatch=%d", glob(path, 0, NULL, &g.g));
    int nocheck = glob(path, GLOB_NOCHECK, NULL, &g.g);
    w += sprintf(w, " nocheck=%d,%d", nocheck, g.g.gl_pathc == 1 && strcmp(g.g.gl_pathv[0], path) == 0);
    globfree(&g.g);
    g.g.gl_offs = 2;
    snprintf(path, sizeof path, "%s/*.log", dir);
    glob(path, GLOB_DOOFFS, NULL, &g.g);
    w += sprintf(w, " offs=%s,%s,%s globCanary=%d", g.g.gl_pathv[0] ? "?" : "null", g.g.gl_pathv[1] ? "?" : "null",
                 basename(g.g.gl_pathv[2]), intact(g.canary, sizeof g.canary));
    globfree(&g.g);

    // libgen: POSIX, the input never written (a literal would fault).
    w += sprintf(w, " basename=%s", basename("/usr/lib/"));
    w += sprintf(w, " dirname=%s", dirname("/usr/lib"));

    // fpos_t and setbuf.
    snprintf(path, sizeof path, "%s/stream", dir);
    FILE *f = fopen(path, "w+");
    struct { fpos_t pos; unsigned char canary[16]; } p;
    memset(p.canary, CANARY, sizeof p.canary);
    fputs("hello", f);
    fgetpos(f, &p.pos);
    fseek(f, 0, SEEK_SET);
    fsetpos(f, &p.pos);
    long at = ftell(f);
    fclose(f);
    struct { char buf[BUFSIZ]; unsigned char canary[8192]; } b;
    memset(b.canary, CANARY, sizeof b.canary);
    f = fopen(path, "w");
    setbuf(f, b.buf);
    for (int i = 0; i < 4000; i++) fputc('x', f);
    fclose(f);
    w += sprintf(w, " fpos=%ld,%d setbuf=%d", at, intact(p.canary, sizeof p.canary), intact(b.canary, sizeof b.canary));

    w += sprintf(w, " name_max=%ld", pathconf(dir, _PC_NAME_MAX));
    w += sprintf(w, " langinfo=%s,%s,%s,%s,%s", nl_langinfo(CODESET), nl_langinfo(DAY_1), nl_langinfo(ABMON_12), nl_langinfo(D_FMT), nl_langinfo(RADIXCHAR));
    void *big = malloc(4 << 20);
    struct mallinfo mi = mallinfo();
    w += sprintf(w, " mallinfo=%d", mi.hblkhd >= (4u << 20) && mi.hblkhd < (1ull << 40));
    free(big);
    (*env)->ReleaseStringUTFChars(env, dirName, dir);
    return out(env, r);
}

// ---- termios, posix_spawn -------------------------------------------------------------------------------------

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_terminal(JNIEnv *env, jclass c) {
    (void)c;
    char r[200], *w = r;
    int master = posix_openpt(O_RDWR | O_NOCTTY);
    if (master < 0 || grantpt(master) || unlockpt(master)) w += sprintf(w, "pty=none");
    else {
        int slave = open(ptsname(master), O_RDWR | O_NOCTTY);
        struct { struct termios t; unsigned char canary[32]; } t;
        memset(t.canary, CANARY, sizeof t.canary);
        int got = tcgetattr(slave, &t.t);
        cfmakeraw(&t.t);
        cfsetospeed(&t.t, B9600);
        int set = tcsetattr(slave, TCSANOW, &t.t);
        struct termios again;
        tcgetattr(slave, &again);
        w += sprintf(w, "get=%d set=%d canary=%d speed=%u raw=%d", got, set, intact(t.canary, sizeof t.canary),
                     (unsigned)cfgetospeed(&again), (again.c_lflag & ICANON) == 0);
        close(slave);
        close(master);
    }
    struct { posix_spawnattr_t a; unsigned char canary[512]; } a;
    struct { posix_spawn_file_actions_t f; unsigned char canary[128]; } fa;
    memset(a.canary, CANARY, sizeof a.canary);
    memset(fa.canary, CANARY, sizeof fa.canary);
    posix_spawnattr_init(&a.a);
    sigset_t none;
    sigemptyset(&none);
    posix_spawnattr_setsigmask(&a.a, &none);
    posix_spawnattr_setflags(&a.a, POSIX_SPAWN_SETSIGMASK);
    posix_spawn_file_actions_init(&fa.f);
    posix_spawn_file_actions_addopen(&fa.f, 1, "/dev/null", O_WRONLY, 0);
    char *argv[] = { "sh", "-c", "echo hidden; exit 7", NULL };
    pid_t pid;
    int spawned = posix_spawn(&pid, "/bin/sh", &fa.f, &a.a, argv, NULL);
    int status = 0;
    if (spawned == 0) waitpid(pid, &status, 0);
    posix_spawn_file_actions_destroy(&fa.f);
    posix_spawnattr_destroy(&a.a);
    w += sprintf(w, " spawn=%d exit=%d canary=%d", spawned, WEXITSTATUS(status), intact(a.canary, sizeof a.canary) && intact(fa.canary, sizeof fa.canary));
    return out(env, r);
}

// ---- name lookup ----------------------------------------------------------------------------------------------

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_netdb(JNIEnv *env, jclass c) {
    (void)c;
    char r[300], *w = r;
    struct addrinfo hints, *res = NULL;
    memset(&hints, 0, sizeof hints);
    hints.ai_family = AF_INET;
    hints.ai_socktype = SOCK_STREAM;
    hints.ai_flags = AI_NUMERICHOST | AI_NUMERICSERV;
    int got = getaddrinfo("127.0.0.1", "8080", &hints, &res);
    int port = got == 0 ? ntohs(((struct sockaddr_in *)res->ai_addr)->sin_port) : -1;
    w += sprintf(w, "got=%d port=%d flags=%d", got, port, got == 0 ? res->ai_flags : -1);
    if (res) freeaddrinfo(res);
    res = NULL;
    w += sprintf(w, " numericserv=%d", getaddrinfo("127.0.0.1", "http", &hints, &res)); // a name, where a number was required
    if (res) freeaddrinfo(res);
    hints.ai_flags = AI_NUMERICHOST;
    res = NULL;
    w += sprintf(w, " numerichost=%d", getaddrinfo("not.a.number", NULL, &hints, &res));
    hints.ai_flags = AI_V4MAPPED; // outside bionic's AI_MASK
    w += sprintf(w, " badflags=%d", getaddrinfo("127.0.0.1", NULL, &hints, &res));
    hints.ai_flags = AI_CANONNAME | AI_NUMERICHOST;
    res = NULL;
    if (getaddrinfo("127.0.0.1", NULL, &hints, &res) == 0) {
        w += sprintf(w, " canon=%s", res->ai_canonname ? res->ai_canonname : "null");
        freeaddrinfo(res);
    }
    struct sockaddr_in sa;
    memset(&sa, 0, sizeof sa);
    sa.sin_family = AF_INET;
    sa.sin_port = htons(80);
    sa.sin_addr.s_addr = htonl(INADDR_LOOPBACK);
    char host[64] = "", serv[16] = "";
    int ni = getnameinfo((struct sockaddr *)&sa, sizeof sa, host, sizeof host, serv, sizeof serv, NI_NUMERICHOST | NI_NUMERICSERV);
    w += sprintf(w, " name=%d,%s:%s strerror=%s", ni, host, serv, gai_strerror(EAI_NONAME));
    return out(env, r);
}

// ---- system properties ----------------------------------------------------------------------------------------

static void readBack(void *cookie, const char *name, const char *value, uint32_t serial) {
    (void)serial;
    snprintf(cookie, 128, "%s=%s", name, value);
}

JNIEXPORT jstring JNICALL Java_dev_motu_android_NdkProbe_properties(JNIEnv *env, jclass c) {
    (void)c;
    char sdk[PROP_VALUE_MAX] = "", read[128] = "";
    __system_property_get("ro.build.version.sdk", sdk);
    const prop_info *model = __system_property_find("ro.product.model");
    if (model) __system_property_read_callback(model, readBack, read);
    char r[400];
    snprintf(r, sizeof r, "sdk=%s api=%d %s missing=%s", sdk, android_get_device_api_level(), read,
             __system_property_find("motu.no.such.property") ? "found" : "null");
    return out(env, r);
}
