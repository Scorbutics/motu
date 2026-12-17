// bionic's long double and its classification, on glibc's libm.
//
// On x86-64, bionic's long double is IEEE binary128 (passed in an XMM register); glibc's is the x87 80-bit one
// (passed on the stack). An app calling sinl() through glibc's sinl would hand it garbage. glibc has every one of
// them for binary128 too, as the *f128 functions: the app's long double IS a _Float128, so the *l names are
// answered by those, exactly.
//
// FP_NAN & co. are numbered differently (bionic: INFINITE 1, NAN 2, NORMAL 4, SUBNORMAL 8, ZERO 16; glibc:
// NAN 0, INFINITE 1, ZERO 2, SUBNORMAL 3, NORMAL 4), so are the __fpclassify functions that return them.
#define _GNU_SOURCE
#define __STDC_WANT_IEC_60559_TYPES_EXT__ 1
#include <math.h>
#include <stdlib.h>
#include <wchar.h>

#define BIONIC __attribute__((visibility("default")))
typedef _Float128 ld; // bionic's long double

#define L1(name) BIONIC ld bionic_##name##l(ld x) { return name##f128(x); }
#define L2(name) BIONIC ld bionic_##name##l(ld x, ld y) { return name##f128(x, y); }
L1(acos) L1(acosh) L1(asin) L1(asinh) L1(atan) L1(atanh) L1(cbrt) L1(ceil) L1(cos) L1(cosh) L1(erf) L1(erfc)
L1(exp) L1(exp2) L1(expm1) L1(fabs) L1(floor) L1(lgamma) L1(log) L1(log10) L1(log1p) L1(log2) L1(logb)
L1(nearbyint) L1(rint) L1(round) L1(sin) L1(sinh) L1(sqrt) L1(tan) L1(tanh) L1(tgamma) L1(trunc)
L2(atan2) L2(copysign) L2(fdim) L2(fmax) L2(fmin) L2(fmod) L2(hypot) L2(nextafter) L2(pow) L2(remainder)
BIONIC ld bionic_fmal(ld x, ld y, ld z) { return fmaf128(x, y, z); }
BIONIC ld bionic_frexpl(ld x, int *e) { return frexpf128(x, e); }
BIONIC ld bionic_ldexpl(ld x, int e) { return ldexpf128(x, e); }
BIONIC ld bionic_scalbnl(ld x, int e) { return scalbnf128(x, e); }
BIONIC ld bionic_scalblnl(ld x, long e) { return scalblnf128(x, e); }
BIONIC int bionic_ilogbl(ld x) { return ilogbf128(x); }
BIONIC long bionic_lrintl(ld x) { return lrintf128(x); }
BIONIC long long bionic_llrintl(ld x) { return llrintf128(x); }
BIONIC long bionic_lroundl(ld x) { return lroundf128(x); }
BIONIC long long bionic_llroundl(ld x) { return llroundf128(x); }
BIONIC ld bionic_modfl(ld x, ld *i) { return modff128(x, i); }
BIONIC ld bionic_remquol(ld x, ld y, int *q) { return remquof128(x, y, q); }
BIONIC ld bionic_lgammal_r(ld x, int *sign) { return lgammaf128_r(x, sign); }
BIONIC ld bionic_nanl(const char *tag) { return nanf128(tag); }
BIONIC void bionic_sincosl(ld x, ld *s, ld *c) { *s = sinf128(x); *c = cosf128(x); }
BIONIC ld bionic_nexttowardl(ld x, ld y) { return nextafterf128(x, y); }
// significand(x) = x scaled into [1, 2): glibc has no binary128 one.
BIONIC ld bionic_significandl(ld x) {
    if (x == 0 || isnan(x) || isinf(x)) return x;
    return scalbnf128(x, -ilogbf128(x));
}
// nexttoward(x, y): the next double (float) after x in the direction of the long double y.
BIONIC double bionic_nexttoward(double x, ld y) {
    if ((ld)x == y) return (double)y;
    return nextafter(x, (ld)x < y ? INFINITY : -INFINITY);
}
BIONIC float bionic_nexttowardf(float x, ld y) {
    if ((ld)x == y) return (float)y;
    return nextafterf(x, (ld)x < y ? INFINITY : -INFINITY);
}
BIONIC ld bionic_strtold(const char *s, char **end) { return strtof128(s, end); }
BIONIC ld bionic_strtold_l(const char *s, char **end, void *locale) { (void)locale; return strtof128(s, end); }
BIONIC ld bionic_wcstold(const wchar_t *s, wchar_t **end) {
    // glibc has no wcstof128: the text is narrowed (a number is ASCII) and read as a binary128.
    char buf[256];
    size_t n = 0;
    while (n < sizeof buf - 1 && s[n] && s[n] < 128) { buf[n] = (char)s[n]; n++; }
    buf[n] = 0;
    char *stop;
    ld v = strtof128(buf, &stop);
    if (end) *end = (wchar_t *)s + (stop - buf);
    return v;
}

// ---- classification --------------------------------------------------------------------------------------
enum { B_FP_INFINITE = 0x01, B_FP_NAN = 0x02, B_FP_NORMAL = 0x04, B_FP_SUBNORMAL = 0x08, B_FP_ZERO = 0x10 };
static int bionicClass(int glibc) {
    switch (glibc) {
    case FP_NAN: return B_FP_NAN;
    case FP_INFINITE: return B_FP_INFINITE;
    case FP_ZERO: return B_FP_ZERO;
    case FP_SUBNORMAL: return B_FP_SUBNORMAL;
    default: return B_FP_NORMAL;
    }
}
BIONIC int bionic___fpclassifyd(double x) { return bionicClass(fpclassify(x)); }
BIONIC int bionic___fpclassify(double x) { return bionicClass(fpclassify(x)); }
BIONIC int bionic___fpclassifyf(float x) { return bionicClass(fpclassify(x)); }
BIONIC int bionic___fpclassifyl(ld x) { return bionicClass(fpclassify(x)); }
BIONIC int bionic_isfinitel(ld x) { return isfinite(x); }
BIONIC int bionic___isfinitel(ld x) { return isfinite(x); }
BIONIC int bionic_isnormall(ld x) { return isnormal(x); }
BIONIC int bionic___isnormall(ld x) { return isnormal(x); }
BIONIC int bionic_isinfl(ld x) { return isinf(x); }
BIONIC int bionic___isinfl(ld x) { return isinf(x); }
BIONIC int bionic_isnanl(ld x) { return isnan(x); }
BIONIC int bionic___isnanl(ld x) { return isnan(x); }
BIONIC int bionic___signbitl(ld x) { return signbit(x); }
