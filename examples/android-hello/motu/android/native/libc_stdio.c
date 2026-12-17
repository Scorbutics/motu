// bionic's stdin, stdout and stderr as an app built for API 21 or 22 names them: &__sF[0], &__sF[1], &__sF[2],
// three of bionic's FILE (152 bytes each) in an array its libc exports. An app built for API 23 and up names
// `stdin`, `stdout` and `stderr`, which glibc exports too (pointers both). So __sF is three placeholders, and
// every function that takes a FILE * maps a pointer into it to glibc's own stream; any other FILE * is glibc's
// already (the app got it from fopen, which glibc answered).
#define _GNU_SOURCE
#include <stdarg.h>
#include <stdio.h>
#include <stdio_ext.h>
#include <wchar.h>

#define BIONIC __attribute__((visibility("default")))

enum { BIONIC_FILE_SIZE = 152 };
BIONIC unsigned char bionic___sF[3][BIONIC_FILE_SIZE] __attribute__((aligned(16)));

FILE *motu_file(FILE *f) {
    unsigned char *p = (unsigned char *)f;
    if (p < bionic___sF[0] || p >= bionic___sF[0] + sizeof bionic___sF) return f;
    switch ((p - bionic___sF[0]) / BIONIC_FILE_SIZE) {
    case 0: return stdin;
    case 1: return stdout;
    default: return stderr;
    }
}
#define F(f) motu_file(f)

BIONIC int bionic_fclose(FILE *f) { return fclose(F(f)); }
BIONIC int bionic_fflush(FILE *f) { return fflush(f ? F(f) : NULL); }
BIONIC int bionic_feof(FILE *f) { return feof(F(f)); }
BIONIC int bionic_ferror(FILE *f) { return ferror(F(f)); }
BIONIC void bionic_clearerr(FILE *f) { clearerr(F(f)); }
BIONIC int bionic_fileno(FILE *f) { return fileno(F(f)); }
BIONIC int bionic_feof_unlocked(FILE *f) { return feof_unlocked(F(f)); }
BIONIC int bionic_ferror_unlocked(FILE *f) { return ferror_unlocked(F(f)); }
BIONIC void bionic_clearerr_unlocked(FILE *f) { clearerr_unlocked(F(f)); }
BIONIC int bionic_fileno_unlocked(FILE *f) { return fileno_unlocked(F(f)); }
BIONIC int bionic_fgetc(FILE *f) { return fgetc(F(f)); }
BIONIC int bionic_getc(FILE *f) { return getc(F(f)); }
BIONIC int bionic_getc_unlocked(FILE *f) { return getc_unlocked(F(f)); }
BIONIC char *bionic_fgets(char *s, int n, FILE *f) { return fgets(s, n, F(f)); }
BIONIC int bionic_ungetc(int c, FILE *f) { return ungetc(c, F(f)); }
BIONIC int bionic_fputc(int c, FILE *f) { return fputc(c, F(f)); }
BIONIC int bionic_putc(int c, FILE *f) { return putc(c, F(f)); }
BIONIC int bionic_putc_unlocked(int c, FILE *f) { return putc_unlocked(c, F(f)); }
BIONIC int bionic_fputs(const char *s, FILE *f) { return fputs(s, F(f)); }
BIONIC size_t bionic_fread(void *p, size_t size, size_t n, FILE *f) { return fread(p, size, n, F(f)); }
BIONIC size_t bionic_fwrite(const void *p, size_t size, size_t n, FILE *f) { return fwrite(p, size, n, F(f)); }
BIONIC int bionic_fseek(FILE *f, long off, int whence) { return fseek(F(f), off, whence); }
BIONIC int bionic_fseeko(FILE *f, off_t off, int whence) { return fseeko(F(f), off, whence); }
BIONIC int bionic_fseeko64(FILE *f, off_t off, int whence) { return fseeko(F(f), off, whence); }
BIONIC long bionic_ftell(FILE *f) { return ftell(F(f)); }
BIONIC off_t bionic_ftello(FILE *f) { return ftello(F(f)); }
BIONIC off_t bionic_ftello64(FILE *f) { return ftello(F(f)); }
BIONIC void bionic_rewind(FILE *f) { rewind(F(f)); }
BIONIC int bionic_setvbuf(FILE *f, char *buf, int mode, size_t size) { return setvbuf(F(f), buf, mode, size); }
BIONIC void bionic_setbuffer(FILE *f, char *buf, int size) { setbuffer(F(f), buf, (size_t)size); }
BIONIC void bionic_setlinebuf(FILE *f) { setlinebuf(F(f)); }
BIONIC void bionic_flockfile(FILE *f) { flockfile(F(f)); }
BIONIC int bionic_ftrylockfile(FILE *f) { return ftrylockfile(F(f)); }
BIONIC void bionic_funlockfile(FILE *f) { funlockfile(F(f)); }
BIONIC int bionic___fsetlocking(FILE *f, int type) { return __fsetlocking(F(f), type); }
BIONIC size_t bionic___fbufsize(FILE *f) { return __fbufsize(F(f)); }
BIONIC size_t bionic___fpending(FILE *f) { return __fpending(F(f)); }
BIONIC int bionic___freading(FILE *f) { return __freading(F(f)); }
BIONIC int bionic___fwriting(FILE *f) { return __fwriting(F(f)); }
BIONIC int bionic___flbf(FILE *f) { return __flbf(F(f)); }
BIONIC int bionic___freadable(FILE *f) { return __freadable(F(f)); }
BIONIC int bionic___fwritable(FILE *f) { return __fwritable(F(f)); }
BIONIC ssize_t bionic_getline(char **line, size_t *n, FILE *f) { return getline(line, n, F(f)); }
BIONIC ssize_t bionic_getdelim(char **line, size_t *n, int delim, FILE *f) { return getdelim(line, n, delim, F(f)); }
BIONIC int bionic_vfprintf(FILE *f, const char *fmt, va_list ap) { return vfprintf(F(f), fmt, ap); }
BIONIC int bionic_fprintf(FILE *f, const char *fmt, ...) {
    va_list ap;
    va_start(ap, fmt);
    int r = vfprintf(F(f), fmt, ap);
    va_end(ap);
    return r;
}
BIONIC int bionic_vfscanf(FILE *f, const char *fmt, va_list ap) { return vfscanf(F(f), fmt, ap); }
BIONIC int bionic_fscanf(FILE *f, const char *fmt, ...) {
    va_list ap;
    va_start(ap, fmt);
    int r = vfscanf(F(f), fmt, ap);
    va_end(ap);
    return r;
}
BIONIC wint_t bionic_fgetwc(FILE *f) { return fgetwc(F(f)); }
BIONIC wint_t bionic_getwc(FILE *f) { return getwc(F(f)); }
BIONIC wint_t bionic_fputwc(wchar_t c, FILE *f) { return fputwc(c, F(f)); }
BIONIC wint_t bionic_putwc(wchar_t c, FILE *f) { return putwc(c, F(f)); }
BIONIC wint_t bionic_ungetwc(wint_t c, FILE *f) { return ungetwc(c, F(f)); }
BIONIC wchar_t *bionic_fgetws(wchar_t *s, int n, FILE *f) { return fgetws(s, n, F(f)); }
BIONIC int bionic_fputws(const wchar_t *s, FILE *f) { return fputws(s, F(f)); }
BIONIC int bionic_fwide(FILE *f, int mode) { return fwide(F(f), mode); }
BIONIC int bionic_vfwprintf(FILE *f, const wchar_t *fmt, va_list ap) { return vfwprintf(F(f), fmt, ap); }
BIONIC int bionic_fwprintf(FILE *f, const wchar_t *fmt, ...) {
    va_list ap;
    va_start(ap, fmt);
    int r = vfwprintf(F(f), fmt, ap);
    va_end(ap);
    return r;
}
BIONIC int bionic_vfwscanf(FILE *f, const wchar_t *fmt, va_list ap) { return vfwscanf(F(f), fmt, ap); }
BIONIC int bionic_fwscanf(FILE *f, const wchar_t *fmt, ...) {
    va_list ap;
    va_start(ap, fmt);
    int r = vfwscanf(F(f), fmt, ap);
    va_end(ap);
    return r;
}
// What bionic's getc and putc macros called before NDK r10: the slow paths of reading and writing a char.
BIONIC int bionic___srget(FILE *f) { return getc(F(f)); }
BIONIC int bionic___swbuf(int c, FILE *f) { return putc(c, F(f)); }

// FORTIFY's checked forms that take a stream (bionic's argument order; glibc has none, or another order).
void motu_fortify_overflow(const char *what);
BIONIC char *bionic___fgets_chk(char *s, int n, FILE *f, size_t size) {
    if (n < 0) motu_fortify_overflow("fgets: size < 0");
    if ((size_t)n > size) motu_fortify_overflow("fgets");
    return fgets(s, n, F(f));
}
BIONIC size_t bionic___fread_chk(void *p, size_t size, size_t n, FILE *f, size_t bufSize) {
    if (size && n > bufSize / size) motu_fortify_overflow("fread");
    return fread(p, size, n, F(f));
}
BIONIC size_t bionic___fwrite_chk(const void *p, size_t size, size_t n, FILE *f, size_t bufSize) {
    if (size && n > bufSize / size) motu_fortify_overflow("fwrite");
    return fwrite(p, size, n, F(f));
}
