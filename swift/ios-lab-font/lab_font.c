// The LAB FONT for the iOS oracle: the system UI font (SF Pro) drawn as an open font instead, so the
// Simulator's frames and the Linux engine's (OpenSwiftUI with OPENSWIFTUI_FONT) are set in the same
// face and compare like with like. Loaded into the lagoon host only (DYLD_INSERT_LIBRARIES, set by
// run-renderer.sh when MOTU_IOS_LAB_FONT names a font file); the app itself never sees it.
//
// It interposes CoreText's font constructors: a font they return whose PostScript name is a system UI
// font (".SFUI-…", ".AppleSystemUIFont…") is replaced by MOTU_LAB_FONT at the same size, its weight
// set on the `wght` axis as the Linux engine sets it (PlatformFontFace.cssWeight), `opsz` at 14 (the
// Linux engine leaves the axis at its default, 14). Every other font is left as it is.
//
// MOTU_LAB_FONT_LOG=1 prints, at exit and every 500 swaps, how many fonts each constructor swapped.

#include <CoreFoundation/CoreFoundation.h>
#include <CoreText/CoreText.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include <pthread.h>

#define INTERPOSE(replacement, original) \
    __attribute__((used)) static const struct { const void *r; const void *o; } interpose_##original \
    __attribute__((section("__DATA,__interpose"))) = { (const void *)&replacement, (const void *)&original };

enum { HOOKS = 8 };
static const char *hook_names[HOOKS] = {
    "CTFontCreateWithFontDescriptor", "CTFontCreateWithFontDescriptorAndOptions", "CTFontCreateUIFontForLanguage",
    "CTFontCreateWithName", "CTFontCreateWithNameAndOptions", "CTFontCreateCopyWithAttributes",
    "CTFontCreateCopyWithSymbolicTraits", "CTFontCreateCopyWithFamily",
};
static long swaps[HOOKS];
static long total;
static pthread_once_t once = PTHREAD_ONCE_INIT;
static CTFontDescriptorRef lab; // the lab font's descriptor, NULL when none could be read
static int logging;

static void report(void) {
    fprintf(stderr, "motu-lab-font: %ld system font(s) drawn as %s:", total, getenv("MOTU_LAB_FONT") ?: "?");
    for (int i = 0; i < HOOKS; i++) if (swaps[i]) fprintf(stderr, " %s=%ld", hook_names[i], swaps[i]);
    fprintf(stderr, "\n");
}

static void load(void) {
    const char *path = getenv("MOTU_LAB_FONT");
    logging = getenv("MOTU_LAB_FONT_LOG") != NULL;
    if (!path || !*path) return;
    CFURLRef url = CFURLCreateFromFileSystemRepresentation(NULL, (const UInt8 *)path, (CFIndex)strlen(path), false);
    CFArrayRef descriptors = url ? CTFontManagerCreateFontDescriptorsFromURL(url) : NULL;
    if (descriptors && CFArrayGetCount(descriptors) > 0) {
        lab = CFRetain(CFArrayGetValueAtIndex(descriptors, 0));
        fprintf(stderr, "motu-lab-font: system UI font → %s\n", path);
    } else {
        fprintf(stderr, "motu-lab-font: could not read %s; the system font is left as it is\n", path);
    }
    if (descriptors) CFRelease(descriptors);
    if (url) CFRelease(url);
    if (logging) atexit(report);
}

static int is_system_ui(CTFontRef font) {
    CFStringRef name = CTFontCopyPostScriptName(font);
    if (!name) return 0;
    char buf[128] = {0};
    CFStringGetCString(name, buf, sizeof buf, kCFStringEncodingUTF8);
    CFRelease(name);
    return strncmp(buf, ".SF", 3) == 0 || strncmp(buf, ".AppleSystemUIFont", 18) == 0;
}

// CSS weight (100 to 900) for a Font.Weight value: the Linux engine's table (PlatformFontFace.cssWeight).
static double css_weight(double w) {
    static const double stops[][2] = {
        {-0.8, 100}, {-0.6, 200}, {-0.4, 300}, {0, 400}, {0.23, 500}, {0.3, 600}, {0.4, 700}, {0.56, 800}, {0.62, 900},
    };
    const int n = sizeof stops / sizeof stops[0];
    if (w <= stops[0][0]) return stops[0][1];
    for (int i = 1; i < n; i++) {
        if (w <= stops[i][0]) {
            double t = (w - stops[i - 1][0]) / (stops[i][0] - stops[i - 1][0]);
            return stops[i - 1][1] + t * (stops[i][1] - stops[i - 1][1]);
        }
    }
    return stops[n - 1][1];
}

static CFNumberRef number(double v) { return CFNumberCreate(NULL, kCFNumberDoubleType, &v); }

static CFNumberRef tag(const char *t) {
    int v = (t[0] << 24) | (t[1] << 16) | (t[2] << 8) | t[3];
    return CFNumberCreate(NULL, kCFNumberIntType, &v);
}

// Takes `font` (+1) and returns the font to use in its place (+1).
static CTFontRef swap(CTFontRef font, int hook) {
    pthread_once(&once, load);
    if (!font || !lab || !is_system_ui(font)) return font;
    double weight = 0;
    CFDictionaryRef traits = CTFontCopyTraits(font);
    if (traits) {
        CFNumberRef w = CFDictionaryGetValue(traits, kCTFontWeightTrait);
        if (w) CFNumberGetValue(w, kCFNumberDoubleType, &weight);
        CFRelease(traits);
    }
    CFNumberRef keys[2] = {tag("wght"), tag("opsz")};
    CFNumberRef values[2] = {number(css_weight(weight)), number(14)};
    CFDictionaryRef variation = CFDictionaryCreate(NULL, (const void **)keys, (const void **)values, 2,
                                                   &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
    const void *attrKeys[1] = {kCTFontVariationAttribute};
    const void *attrValues[1] = {variation};
    CFDictionaryRef attributes = CFDictionaryCreate(NULL, attrKeys, attrValues, 1,
                                                    &kCFTypeDictionaryKeyCallBacks, &kCFTypeDictionaryValueCallBacks);
    CTFontDescriptorRef descriptor = CTFontDescriptorCreateCopyWithAttributes(lab, attributes);
    // Within this library the names are CoreText's own: this call is not interposed.
    CTFontRef replaced = CTFontCreateWithFontDescriptor(descriptor, CTFontGetSize(font), NULL);
    for (int i = 0; i < 2; i++) { CFRelease(keys[i]); CFRelease(values[i]); }
    CFRelease(variation);
    CFRelease(attributes);
    CFRelease(descriptor);
    if (!replaced) return font;
    CFRelease(font);
    swaps[hook]++;
    if (logging && ++total % 500 == 1) report();
    return replaced;
}

static CTFontRef lab_CTFontCreateWithFontDescriptor(CTFontDescriptorRef d, CGFloat size, const CGAffineTransform *m) {
    return swap(CTFontCreateWithFontDescriptor(d, size, m), 0);
}
static CTFontRef lab_CTFontCreateWithFontDescriptorAndOptions(CTFontDescriptorRef d, CGFloat size, const CGAffineTransform *m, CTFontOptions o) {
    return swap(CTFontCreateWithFontDescriptorAndOptions(d, size, m, o), 1);
}
static CTFontRef lab_CTFontCreateUIFontForLanguage(CTFontUIFontType t, CGFloat size, CFStringRef language) {
    return swap(CTFontCreateUIFontForLanguage(t, size, language), 2);
}
static CTFontRef lab_CTFontCreateWithName(CFStringRef name, CGFloat size, const CGAffineTransform *m) {
    return swap(CTFontCreateWithName(name, size, m), 3);
}
static CTFontRef lab_CTFontCreateWithNameAndOptions(CFStringRef name, CGFloat size, const CGAffineTransform *m, CTFontOptions o) {
    return swap(CTFontCreateWithNameAndOptions(name, size, m, o), 4);
}
static CTFontRef lab_CTFontCreateCopyWithAttributes(CTFontRef f, CGFloat size, const CGAffineTransform *m, CTFontDescriptorRef a) {
    return swap(CTFontCreateCopyWithAttributes(f, size, m, a), 5);
}
static CTFontRef lab_CTFontCreateCopyWithSymbolicTraits(CTFontRef f, CGFloat size, const CGAffineTransform *m, CTFontSymbolicTraits v, CTFontSymbolicTraits mask) {
    return swap(CTFontCreateCopyWithSymbolicTraits(f, size, m, v, mask), 6);
}
static CTFontRef lab_CTFontCreateCopyWithFamily(CTFontRef f, CGFloat size, const CGAffineTransform *m, CFStringRef family) {
    return swap(CTFontCreateCopyWithFamily(f, size, m, family), 7);
}

INTERPOSE(lab_CTFontCreateWithFontDescriptor, CTFontCreateWithFontDescriptor)
INTERPOSE(lab_CTFontCreateWithFontDescriptorAndOptions, CTFontCreateWithFontDescriptorAndOptions)
INTERPOSE(lab_CTFontCreateUIFontForLanguage, CTFontCreateUIFontForLanguage)
INTERPOSE(lab_CTFontCreateWithName, CTFontCreateWithName)
INTERPOSE(lab_CTFontCreateWithNameAndOptions, CTFontCreateWithNameAndOptions)
INTERPOSE(lab_CTFontCreateCopyWithAttributes, CTFontCreateCopyWithAttributes)
INTERPOSE(lab_CTFontCreateCopyWithSymbolicTraits, CTFontCreateCopyWithSymbolicTraits)
INTERPOSE(lab_CTFontCreateCopyWithFamily, CTFontCreateCopyWithFamily)
