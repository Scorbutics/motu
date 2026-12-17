// abi.c's other half: regex, glob, termios, posix_spawn and name lookup, whose types are laid out differently in
// bionic (regex_t, regmatch_t, glob_t, struct termios, the posix_spawn objects, struct addrinfo) or whose flags
// and answers are numbered differently. Each takes the app's bionic shape and calls glibc with glibc's.
#define _GNU_SOURCE
#include "ndk.h"

#include <errno.h>
#include <glob.h>
#include <netdb.h>
#include <regex.h>
#include <signal.h>
#include <spawn.h>
#include <stdint.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/socket.h>
#include <termios.h>
#include <unistd.h>

#define BIONIC __attribute__((visibility("default")))

// ---- regex: bionic's regex_t is { re_magic; re_nsub; re_endp; re_g }, and its regmatch_t has ssize_t offsets ----
// The glibc regex_t lives on the heap, held in re_g, which bionic calls "none of your business".

typedef struct { int re_magic; size_t re_nsub; const char *re_endp; regex_t *re_g; } bregex;
typedef struct { ssize_t rm_so, rm_eo; } bregmatch;
#define B_REG_NOSUB 04
#define B_REG_NEWLINE 010
#define B_REG_NOSPEC 020
#define B_REG_PEND 040

static int regexError(int glibc) {
    switch (glibc) { // glibc's 14...16 are not bionic's
    case REG_EEND: return 2;      // REG_BADPAT
    case REG_ESIZE: return 12;    // REG_ESPACE
    case REG_ERPAREN: return 8;   // REG_EPAREN
    default: return glibc;
    }
}

BIONIC int bionic_regcomp(bregex *re, const char *pattern, int flags) {
    size_t len = flags & B_REG_PEND ? (size_t)(re->re_endp - pattern) : strlen(pattern);
    // REG_NOSPEC (every character literal) has no glibc flag: each character becomes a one-character bracket.
    char *own = malloc(flags & B_REG_NOSPEC ? len * 7 + 1 : len + 1);
    if (!own) return 12;
    if (flags & B_REG_NOSPEC) {
        char *o = own;
        for (size_t i = 0; i < len; i++) o += sprintf(o, pattern[i] == '^' ? "[[=^=]]" : "[%c]", pattern[i]);
        *o = 0;
    } else {
        memcpy(own, pattern, len);
        own[len] = 0;
    }
    int g = flags & (REG_EXTENDED | REG_ICASE);
    if (flags & B_REG_NOSUB) g |= REG_NOSUB;
    if (flags & B_REG_NEWLINE) g |= REG_NEWLINE;
    regex_t *r = malloc(sizeof *r);
    int err = r ? regcomp(r, own, g) : REG_ESPACE;
    free(own);
    if (err) { free(r); return regexError(err); }
    re->re_magic = 0xf265; // bionic's MAGIC1
    re->re_nsub = r->re_nsub;
    re->re_g = r;
    return 0;
}

BIONIC int bionic_regexec(const bregex *re, const char *string, size_t n, bregmatch *match, int eflags) {
    if (!re || !re->re_g) return 2;
    regmatch_t local[16], *m = n <= 16 ? local : malloc(n * sizeof *m);
    if (!m) return 12;
    if ((eflags & REG_STARTEND) && match) { m[0].rm_so = (regoff_t)match[0].rm_so; m[0].rm_eo = (regoff_t)match[0].rm_eo; }
    int r = regexec(re->re_g, string, n, n ? m : NULL, eflags & (REG_NOTBOL | REG_NOTEOL | REG_STARTEND));
    if (r == 0 && match) for (size_t i = 0; i < n; i++) { match[i].rm_so = m[i].rm_so; match[i].rm_eo = m[i].rm_eo; }
    if (m != local) free(m);
    return r == 0 ? 0 : regexError(r);
}

BIONIC size_t bionic_regerror(int code, const bregex *re, char *buf, size_t size) {
    static const char *const bionicOnly[] = { "empty (sub)expression", "\"can't happen\" -- you found a bug",
                                              "invalid argument to regex routine", "illegal byte sequence" };
    const char *own = code >= 14 && code <= 17 ? bionicOnly[code - 14] : NULL;
    if (!own) return regerror(code, re ? re->re_g : NULL, buf, size);
    if (size) snprintf(buf, size, "%s", own);
    return strlen(own) + 1;
}

BIONIC void bionic_regfree(bregex *re) {
    if (!re || !re->re_g) return;
    regfree(re->re_g);
    free(re->re_g);
    re->re_g = NULL;
}

// ---- glob: bionic's glob_t is BSD's, its flags and answers are numbered differently -------------------------
// glibc globs into its own glob_t; the paths are copied into the app's, which owns them until its globfree.

typedef struct {
    size_t gl_pathc, gl_matchc, gl_offs;
    int gl_flags;
    char **gl_pathv;
    int (*gl_errfunc)(const char *, int);
    void *gl_closedir, *gl_readdir, *gl_opendir, *gl_lstat, *gl_stat;
} bglob;

enum { B_APPEND = 1, B_DOOFFS = 2, B_ERR = 4, B_MARK = 8, B_NOCHECK = 0x10, B_NOSORT = 0x20, B_ALTDIRFUNC = 0x40,
       B_BRACE = 0x80, B_MAGCHAR = 0x100, B_NOMAGIC = 0x200, B_TILDE = 0x800, B_NOESCAPE = 0x2000 };

BIONIC int bionic_glob(const char *pattern, int flags, int (*errfunc)(const char *, int), bglob *pglob) {
    if (flags & B_ALTDIRFUNC) return -1; // bionic's directory callbacks hand out bionic dirents: not offered
    static const int map[][2] = { { B_ERR, GLOB_ERR }, { B_MARK, GLOB_MARK }, { B_NOCHECK, GLOB_NOCHECK },
                                  { B_NOSORT, GLOB_NOSORT }, { B_BRACE, GLOB_BRACE }, { B_NOMAGIC, GLOB_NOMAGIC },
                                  { B_TILDE, GLOB_TILDE }, { B_NOESCAPE, GLOB_NOESCAPE } };
    int g = 0;
    for (size_t i = 0; i < sizeof map / sizeof *map; i++) if (flags & map[i][0]) g |= map[i][1];
    glob_t found;
    memset(&found, 0, sizeof found);
    int r = glob(pattern, g, errfunc, &found);
    if (!(flags & B_APPEND)) { pglob->gl_pathc = 0; pglob->gl_pathv = NULL; }
    size_t offs = flags & B_DOOFFS ? pglob->gl_offs : 0, had = pglob->gl_pathc, more = r == 0 ? found.gl_pathc : 0;
    char **v = realloc(pglob->gl_pathv, (offs + had + more + 1) * sizeof *v);
    if (!v) { globfree(&found); return -1; } // GLOB_NOSPACE
    if (!(flags & B_APPEND)) for (size_t i = 0; i < offs; i++) v[i] = NULL;
    for (size_t i = 0; i < more; i++) v[offs + had + i] = strdup(found.gl_pathv[i]);
    v[offs + had + more] = NULL;
    pglob->gl_pathv = v;
    pglob->gl_pathc = had + more;
    pglob->gl_matchc = more;
    pglob->gl_flags = flags | (found.gl_flags & GLOB_MAGCHAR ? B_MAGCHAR : 0);
    pglob->gl_errfunc = errfunc;
    globfree(&found);
    return r == 0 ? 0 : r == GLOB_NOSPACE ? -1 : r == GLOB_ABORTED ? -2 : -3;
}

BIONIC void bionic_globfree(bglob *pglob) {
    if (!pglob->gl_pathv) return;
    for (size_t i = 0; i < pglob->gl_offs + pglob->gl_pathc; i++) free(pglob->gl_pathv[i]);
    free(pglob->gl_pathv);
    pglob->gl_pathv = NULL;
    pglob->gl_pathc = 0;
}

// ---- termios: bionic's struct termios is the kernel's (36 bytes); glibc's adds speeds after it (60) ----------
// glibc's tcgetattr wrote those 24 bytes past the app's struct.

typedef struct { tcflag_t c_iflag, c_oflag, c_cflag, c_lflag; cc_t c_line, c_cc[19]; } bterm;

BIONIC int bionic_tcgetattr(int fd, bterm *t) { return ioctl(fd, TCGETS, t); }
BIONIC int bionic_tcsetattr(int fd, int action, const bterm *t) {
    switch (action) {
    case TCSANOW: return ioctl(fd, TCSETS, t);
    case TCSADRAIN: return ioctl(fd, TCSETSW, t);
    case TCSAFLUSH: return ioctl(fd, TCSETSF, t);
    default: errno = EINVAL; return -1;
    }
}
BIONIC speed_t bionic_cfgetospeed(const bterm *t) { return t->c_cflag & CBAUD; }
BIONIC speed_t bionic_cfgetispeed(const bterm *t) { return t->c_cflag & CBAUD; }
BIONIC int bionic_cfsetospeed(bterm *t, speed_t s) {
    if (s & ~CBAUD) { errno = EINVAL; return -1; }
    t->c_cflag = (t->c_cflag & ~CBAUD) | s;
    return 0;
}
BIONIC int bionic_cfsetispeed(bterm *t, speed_t s) { return bionic_cfsetospeed(t, s); }
BIONIC int bionic_cfsetspeed(bterm *t, speed_t s) { return bionic_cfsetospeed(t, s); }
BIONIC void bionic_cfmakeraw(bterm *t) {
    t->c_iflag &= ~(IGNBRK | BRKINT | PARMRK | ISTRIP | INLCR | IGNCR | ICRNL | IXON);
    t->c_oflag &= ~OPOST;
    t->c_lflag &= ~(ECHO | ECHONL | ICANON | ISIG | IEXTEN);
    t->c_cflag &= ~(CSIZE | PARENB);
    t->c_cflag |= CS8;
    t->c_cc[VMIN] = 1;
    t->c_cc[VTIME] = 0;
}
BIONIC int bionic_tcgetwinsize(int fd, struct winsize *w) { return ioctl(fd, TIOCGWINSZ, w); }
BIONIC int bionic_tcsetwinsize(int fd, const struct winsize *w) { return ioctl(fd, TIOCSWINSZ, w); }

// ---- posix_spawn: bionic's attributes and file actions are a pointer each; glibc's are 336 and 80 bytes ------

typedef struct { posix_spawnattr_t *glibc; } bspawnattr;
typedef struct { posix_spawn_file_actions_t *glibc; } bspawnfa;
typedef unsigned long bset;

static sigset_t fullSet(const bset *in) { sigset_t s; sigemptyset(&s); memcpy(&s, in, sizeof *in); return s; }

BIONIC int bionic_posix_spawnattr_init(bspawnattr *a) {
    if (!(a->glibc = malloc(sizeof *a->glibc))) return ENOMEM;
    return posix_spawnattr_init(a->glibc);
}
BIONIC int bionic_posix_spawnattr_destroy(bspawnattr *a) {
    int r = posix_spawnattr_destroy(a->glibc);
    free(a->glibc);
    a->glibc = NULL;
    return r;
}
// POSIX_SPAWN_* agree up to SETSID; bionic's CLOEXEC_DEFAULT (0x100) has no glibc equivalent and is dropped.
BIONIC int bionic_posix_spawnattr_setflags(bspawnattr *a, short f) { return posix_spawnattr_setflags(a->glibc, f & 0xff); }
BIONIC int bionic_posix_spawnattr_getflags(const bspawnattr *a, short *f) { return posix_spawnattr_getflags(a->glibc, f); }
BIONIC int bionic_posix_spawnattr_setpgroup(bspawnattr *a, pid_t p) { return posix_spawnattr_setpgroup(a->glibc, p); }
BIONIC int bionic_posix_spawnattr_getpgroup(const bspawnattr *a, pid_t *p) { return posix_spawnattr_getpgroup(a->glibc, p); }
BIONIC int bionic_posix_spawnattr_setschedparam(bspawnattr *a, const struct sched_param *p) { return posix_spawnattr_setschedparam(a->glibc, p); }
BIONIC int bionic_posix_spawnattr_getschedparam(const bspawnattr *a, struct sched_param *p) { return posix_spawnattr_getschedparam(a->glibc, p); }
BIONIC int bionic_posix_spawnattr_setschedpolicy(bspawnattr *a, int p) { return posix_spawnattr_setschedpolicy(a->glibc, p); }
BIONIC int bionic_posix_spawnattr_getschedpolicy(const bspawnattr *a, int *p) { return posix_spawnattr_getschedpolicy(a->glibc, p); }
BIONIC int bionic_posix_spawnattr_setsigmask(bspawnattr *a, const bset *s) { sigset_t g = fullSet(s); return posix_spawnattr_setsigmask(a->glibc, &g); }
BIONIC int bionic_posix_spawnattr_setsigdefault(bspawnattr *a, const bset *s) { sigset_t g = fullSet(s); return posix_spawnattr_setsigdefault(a->glibc, &g); }
BIONIC int bionic_posix_spawnattr_getsigmask(const bspawnattr *a, bset *s) {
    sigset_t g; int r = posix_spawnattr_getsigmask(a->glibc, &g); if (r == 0) memcpy(s, &g, sizeof *s); return r;
}
BIONIC int bionic_posix_spawnattr_getsigdefault(const bspawnattr *a, bset *s) {
    sigset_t g; int r = posix_spawnattr_getsigdefault(a->glibc, &g); if (r == 0) memcpy(s, &g, sizeof *s); return r;
}
BIONIC int bionic_posix_spawnattr_setsigmask64(bspawnattr *a, const bset *s) { return bionic_posix_spawnattr_setsigmask(a, s); }
BIONIC int bionic_posix_spawnattr_setsigdefault64(bspawnattr *a, const bset *s) { return bionic_posix_spawnattr_setsigdefault(a, s); }
BIONIC int bionic_posix_spawnattr_getsigmask64(const bspawnattr *a, bset *s) { return bionic_posix_spawnattr_getsigmask(a, s); }
BIONIC int bionic_posix_spawnattr_getsigdefault64(const bspawnattr *a, bset *s) { return bionic_posix_spawnattr_getsigdefault(a, s); }

BIONIC int bionic_posix_spawn_file_actions_init(bspawnfa *f) {
    if (!(f->glibc = malloc(sizeof *f->glibc))) return ENOMEM;
    return posix_spawn_file_actions_init(f->glibc);
}
BIONIC int bionic_posix_spawn_file_actions_destroy(bspawnfa *f) {
    int r = posix_spawn_file_actions_destroy(f->glibc);
    free(f->glibc);
    f->glibc = NULL;
    return r;
}
BIONIC int bionic_posix_spawn_file_actions_addopen(bspawnfa *f, int fd, const char *path, int flags, mode_t mode) {
    return posix_spawn_file_actions_addopen(f->glibc, fd, path, flags, mode);
}
BIONIC int bionic_posix_spawn_file_actions_addclose(bspawnfa *f, int fd) { return posix_spawn_file_actions_addclose(f->glibc, fd); }
BIONIC int bionic_posix_spawn_file_actions_adddup2(bspawnfa *f, int fd, int to) { return posix_spawn_file_actions_adddup2(f->glibc, fd, to); }
BIONIC int bionic_posix_spawn_file_actions_addchdir_np(bspawnfa *f, const char *path) { return posix_spawn_file_actions_addchdir_np(f->glibc, path); }
BIONIC int bionic_posix_spawn_file_actions_addfchdir_np(bspawnfa *f, int fd) { return posix_spawn_file_actions_addfchdir_np(f->glibc, fd); }

BIONIC int bionic_posix_spawn(pid_t *pid, const char *path, const bspawnfa *f, const bspawnattr *a, char *const argv[], char *const envp[]) {
    return posix_spawn(pid, path, f ? f->glibc : NULL, a ? a->glibc : NULL, argv, envp);
}
BIONIC int bionic_posix_spawnp(pid_t *pid, const char *file, const bspawnfa *f, const bspawnattr *a, char *const argv[], char *const envp[]) {
    return posix_spawnp(pid, file, f ? f->glibc : NULL, a ? a->glibc : NULL, argv, envp);
}

// ---- name lookup: bionic's struct addrinfo has ai_canonname before ai_addr, and its AI_, NI_ and EAI_ values ---
// are BSD's. bionic_translation swapped the two fields and passed the flags through, so AI_ADDRCONFIG arrived as
// glibc's AI_NUMERICSERV and every lookup of a service by name failed; its errors arrived negative.

struct baddrinfo { int ai_flags, ai_family, ai_socktype, ai_protocol; socklen_t ai_addrlen; char *ai_canonname; struct sockaddr *ai_addr; struct baddrinfo *ai_next; };

enum { B_AI_PASSIVE = 1, B_AI_CANONNAME = 2, B_AI_NUMERICHOST = 4, B_AI_NUMERICSERV = 8, B_AI_ADDRCONFIG = 0x400 };
static const int aiMap[][2] = { { B_AI_PASSIVE, AI_PASSIVE }, { B_AI_CANONNAME, AI_CANONNAME }, { B_AI_NUMERICHOST, AI_NUMERICHOST },
                                { B_AI_NUMERICSERV, AI_NUMERICSERV }, { B_AI_ADDRCONFIG, AI_ADDRCONFIG } };
static const int niMap[][2] = { { 1, NI_NOFQDN }, { 2, NI_NUMERICHOST }, { 4, NI_NAMEREQD }, { 8, NI_NUMERICSERV }, { 0x10, NI_DGRAM } };

static int mapFlags(const int (*map)[2], size_t n, int flags, int toGlibc) {
    int out = 0;
    for (size_t i = 0; i < n; i++) if (flags & map[i][toGlibc ? 0 : 1]) out |= map[i][toGlibc ? 1 : 0];
    return out;
}

static int eai(int glibc) {
    switch (glibc) {
    case 0: return 0;
    case EAI_ADDRFAMILY: return 1;
    case EAI_AGAIN: return 2;
    case EAI_BADFLAGS: return 3;
    case EAI_FAIL: return 4;
    case EAI_FAMILY: return 5;
    case EAI_MEMORY: return 6;
    case EAI_NODATA: return 7;
    case EAI_NONAME: return 8;
    case EAI_SERVICE: return 9;
    case EAI_SOCKTYPE: return 10;
    case EAI_SYSTEM: return 11;
    case EAI_OVERFLOW: return 14;
    default: return 4;
    }
}

static void swapAddrinfo(struct baddrinfo *it, int fromGlibc) {
    for (; it; it = it->ai_next) {
        // The two 8-byte fields at 24 and 32 trade places; everything else lines up.
        char *a = it->ai_canonname;
        it->ai_canonname = (char *)it->ai_addr;
        it->ai_addr = (struct sockaddr *)a;
        it->ai_flags = mapFlags(aiMap, sizeof aiMap / sizeof *aiMap, it->ai_flags, !fromGlibc);
    }
}

BIONIC int bionic_getaddrinfo(const char *node, const char *service, const struct baddrinfo *hints, struct baddrinfo **res) {
    struct addrinfo g, *out = NULL;
    if (hints) {
        if (hints->ai_flags & ~(B_AI_PASSIVE | B_AI_CANONNAME | B_AI_NUMERICHOST | B_AI_NUMERICSERV | B_AI_ADDRCONFIG)) return 3; // bionic's AI_MASK
        memset(&g, 0, sizeof g);
        g.ai_flags = mapFlags(aiMap, sizeof aiMap / sizeof *aiMap, hints->ai_flags, 1);
        g.ai_family = hints->ai_family;
        g.ai_socktype = hints->ai_socktype;
        g.ai_protocol = hints->ai_protocol;
    }
    int r = getaddrinfo(node, service, hints ? &g : NULL, &out);
    if (r == 0) { swapAddrinfo((struct baddrinfo *)out, 1); *res = (struct baddrinfo *)out; }
    return eai(r);
}

BIONIC void bionic_freeaddrinfo(struct baddrinfo *ai) {
    swapAddrinfo(ai, 0);
    freeaddrinfo((struct addrinfo *)ai);
}

BIONIC int bionic_getnameinfo(const struct sockaddr *sa, socklen_t len, char *host, size_t hostLen, char *serv, size_t servLen, int flags) {
    return eai(getnameinfo(sa, len, host, (socklen_t)hostLen, serv, (socklen_t)servLen, mapFlags(niMap, sizeof niMap / sizeof *niMap, flags, 1)));
}

BIONIC const char *bionic_gai_strerror(int code) {
    static const int glibc[] = { 0, EAI_ADDRFAMILY, EAI_AGAIN, EAI_BADFLAGS, EAI_FAIL, EAI_FAMILY, EAI_MEMORY, EAI_NODATA,
                                 EAI_NONAME, EAI_SERVICE, EAI_SOCKTYPE, EAI_SYSTEM, 0, 0, EAI_OVERFLOW };
    if (code == 0) return "Success";
    if (code == 12) return "Invalid value for hints";
    if (code == 13) return "Resolved protocol is unknown";
    if (code < 0 || code > 14) return "Unknown error";
    return gai_strerror(glibc[code]);
}
