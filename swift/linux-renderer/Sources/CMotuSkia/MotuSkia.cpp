// MotuSkia.h on Skia's C++ API. See the header for what each call draws.
#include "MotuSkia.h"

#include <cmath>
#include <vector>

#include "include/core/SkCanvas.h"
#include "include/core/SkColorFilter.h"
#include "include/codec/SkCodec.h"
#include "include/codec/SkEncodedOrigin.h"
#ifdef MOTU_SKIA_SVG
#include "include/core/SkStream.h"
#include "modules/skunicode/include/SkUnicode.h"
#include "modules/skunicode/include/SkUnicode_icu.h"
#include "modules/svg/include/SkSVGDOM.h"
#include "modules/svg/include/SkSVGSVG.h"
#endif
#include "include/codec/SkJpegDecoder.h"
#include "include/codec/SkPngDecoder.h"
#include <mutex>
#include <string>
#include <algorithm>
#include <string_view>
#include <unordered_map>
#include "include/core/SkColorSpace.h"
#include "include/core/SkData.h"
#include "include/core/SkFont.h"
#include "include/core/SkFontArguments.h"
#include "include/core/SkFontMgr.h"
#include "include/core/SkImage.h"
#include "include/core/SkImageFilter.h"
#include "include/core/SkPaint.h"
#include "include/core/SkPath.h"
#include "include/core/SkPathBuilder.h"
#include "include/core/SkRRect.h"
#include "include/core/SkStream.h"
#include "include/core/SkShader.h"
#include "include/core/SkSurface.h"
#include "include/core/SkTextBlob.h"
#include "include/core/SkTypeface.h"
#include "include/effects/SkGradientShader.h"
#include "include/encode/SkPngEncoder.h"
#include "include/core/SkPixmap.h"
#include <cstdlib>
#include <cstring>
#include "include/effects/SkImageFilters.h"
#include "include/ports/SkFontMgr_empty.h"
#include "include/utils/SkParsePath.h"

struct motu_sk_surface {
    sk_sp<SkSurface> surface;
    float scale;
    /// Rows this surface draws on, when it shares another's pixels (`motu_sk_surface_rows`); empty: all.
    SkIRect rows;
};

struct motu_sk_typeface {
    sk_sp<SkTypeface> typeface;
    /// Bold is asked of a font that has only its regular (the fallback for Chinese): its strokes are thickened.
    bool embolden = false;
};

namespace {

SkColor4f color4(const float c[4]) { return {c[0], c[1], c[2], c[3]}; }

SkCanvas *canvas(motu_sk_surface *s) { return s->surface->getCanvas(); }

/// Skia's paths from the snapshot's SVG data; empty when it cannot be read.
std::optional<SkPath> path(const char *svg, bool even_odd) {
    auto p = SkParsePath::FromSVGString(svg);
    if (!p) return std::nullopt;
    p->setFillType(even_odd ? SkPathFillType::kEvenOdd : SkPathFillType::kWinding);
    return p;
}

SkPath polygons(const float *xy, const int *sizes, int count, bool even_odd) {
    SkPathBuilder b(even_odd ? SkPathFillType::kEvenOdd : SkPathFillType::kWinding);
    for (int i = 0; i < count; i++) {
        int n = sizes[i];
        if (n < 3) { xy += 2 * n; continue; }
        b.moveTo(xy[0], xy[1]);
        for (int j = 1; j < n; j++) b.lineTo(xy[2 * j], xy[2 * j + 1]);
        b.close();
        xy += 2 * n;
    }
    return b.detach();
}

/// A paint for a fill: its colour or gradient, `opacity` over it, antialiased, not dithered.
SkPaint paint(const motu_sk_shading *s, float opacity) {
    SkPaint p;
    p.setAntiAlias(true);
    // One stop is its colour everywhere, whatever the geometry (a gradient whose two ends meet included).
    if (s->kind != 0 && s->count == 1) {
        SkColor4f c = color4(s->colors);
        c.fA *= opacity;
        p.setColor(c);
        return p;
    }
    if (s->kind == 0 || s->count == 0) {
        SkColor4f c = color4(s->solid);
        c.fA *= opacity;
        p.setColor(c);
        return p;
    }
    std::vector<SkColor4f> colors(s->count);
    std::vector<float> positions(s->locations, s->locations + s->count);
    for (int i = 0; i < s->count; i++) colors[i] = color4(s->colors + 4 * i);
    // Stops interpolated as given (not premultiplied), clamped past either end, as the raster does.
    SkGradientShader::Interpolation unpremul;
    sk_sp<SkShader> shader;
    switch (s->kind) {
    case 1: {
        SkPoint pts[2] = {{s->x0, s->y0}, {s->x1, s->y1}};
        shader = SkGradientShader::MakeLinear(pts, colors.data(), nullptr, positions.data(), s->count,
                                              SkTileMode::kClamp, unpremul, nullptr);
        break;
    }
    case 2: {
        // An ellipse: a circle of the horizontal radius, its vertical axis scaled by `aspect`.
        SkMatrix m = SkMatrix::Scale(1, s->aspect > 0 ? s->aspect : 1);
        m.postTranslate(s->x0, s->y0);
        // Equal radii are left equal: Skia draws that degenerate cone as the raster does (the first
        // colour inside the radius, the last outside); a nudge apart is a thin cone it mis-draws.
        float r0 = s->r0, r1 = s->r1;
        shader = SkGradientShader::MakeTwoPointConical({0, 0}, r0, {0, 0}, r1, colors.data(), nullptr,
                                                       positions.data(), s->count, SkTileMode::kClamp, unpremul, &m);
        break;
    }
    case 3: {
        // Clockwise from a0 over (a1 - a0): a sweep from 0 in a frame turned to a0, mirrored when the
        // span runs the other way.
        float span = s->a1 - s->a0;
        float degrees = std::fabs(span) * 180.f / float(M_PI);
        if (degrees <= 0) degrees = 1e-4f;
        SkMatrix m;
        if (span < 0) m.setScale(1, -1);
        m.postRotate(s->a0 * 180.f / float(M_PI));
        m.postTranslate(s->x0, s->y0);
        shader = SkGradientShader::MakeSweep(0, 0, colors.data(), nullptr, positions.data(), s->count,
                                             SkTileMode::kClamp, 0, degrees, unpremul, &m);
        break;
    }
    }
    p.setShader(shader);
    p.setAlphaf(opacity);
    return p;
}

/// The coverage as an alpha-only image.
sk_sp<SkImage> coverage(int width, int height, const uint8_t *values) {
    SkImageInfo info = SkImageInfo::MakeA8(width, height);
    return SkImages::RasterFromPixmapCopy(SkPixmap(info, values, size_t(width)));
}

}  // namespace

extern "C" {

namespace {
// Glyph coverage as the font rasterizer gives it, no contrast or gamma on top: text weighs what
// MotuRaster's FreeType coverage weighs.
const SkSurfaceProps kProps(0, kUnknown_SkPixelGeometry, 0, 1);
}

motu_sk_surface *motu_sk_surface_raster(int width, int height, float scale, const float background[4]) {
    SkImageInfo info = SkImageInfo::Make(width > 0 ? width : 1, height > 0 ? height : 1, kRGBA_8888_SkColorType,
                                         kPremul_SkAlphaType);
    auto surface = SkSurfaces::Raster(info, &kProps);
    if (!surface) return nullptr;
    surface->getCanvas()->clear(color4(background));
    surface->getCanvas()->scale(scale, scale);
    return new motu_sk_surface{surface, scale, SkIRect::MakeEmpty()};
}

motu_sk_surface *motu_sk_surface_rows(motu_sk_surface *base, int y, int height) {
    SkPixmap pixmap;
    if (!base->surface->peekPixels(&pixmap)) return nullptr;
    auto surface = SkSurfaces::WrapPixels(pixmap, &kProps);
    if (!surface) return nullptr;
    SkIRect rows = SkIRect::MakeXYWH(0, y, pixmap.width(), height);
    // Below every save: no restore takes it away.
    surface->getCanvas()->clipIRect(rows);
    surface->getCanvas()->scale(base->scale, base->scale);
    return new motu_sk_surface{surface, base->scale, rows};
}

void motu_sk_surface_free(motu_sk_surface *s) { delete s; }

void motu_sk_surface_read_rgb(motu_sk_surface *s, uint8_t *out) {
    int w = s->surface->width(), h = s->surface->height();
    std::vector<uint8_t> rgba(size_t(w) * h * 4);
    SkImageInfo info = SkImageInfo::Make(w, h, kRGBA_8888_SkColorType, kUnpremul_SkAlphaType);
    s->surface->readPixels(info, rgba.data(), size_t(w) * 4, 0, 0);
    for (size_t i = 0, n = size_t(w) * h; i < n; i++) {
        out[i * 3] = rgba[i * 4];
        out[i * 3 + 1] = rgba[i * 4 + 1];
        out[i * 3 + 2] = rgba[i * 4 + 2];
    }
}

void motu_sk_surface_read_rgba(motu_sk_surface *s, int x, int y, int width, int height, uint8_t *out) {
    SkImageInfo info = SkImageInfo::Make(width, height, kRGBA_8888_SkColorType, kUnpremul_SkAlphaType);
    s->surface->readPixels(info, out, size_t(width) * 4, x, y);
}

void motu_sk_save(motu_sk_surface *s) { canvas(s)->save(); }
void motu_sk_restore(motu_sk_surface *s) { canvas(s)->restore(); }
void motu_sk_concat(motu_sk_surface *s, const float m[6]) {
    canvas(s)->concat(SkMatrix::MakeAll(m[0], m[2], m[4], m[1], m[3], m[5], 0, 0, 1));
}

void motu_sk_project(motu_sk_surface *s, const float m[9]) {
    canvas(s)->concat(SkMatrix::MakeAll(m[0], m[3], m[6], m[1], m[4], m[7], m[2], m[5], m[8]));
}

bool motu_sk_clip_path(motu_sk_surface *s, const char *svg, bool even_odd) {
    auto p = path(svg, even_odd);
    if (!p) return false;
    canvas(s)->clipPath(*p, SkClipOp::kIntersect, true);
    return true;
}

void motu_sk_fill_shape(motu_sk_surface *s, int shape, float x, float y, float width, float height, float radius,
                        const motu_sk_shading *shading, float opacity) {
    if (opacity <= 0 || width <= 0 || height <= 0) return;
    if (shading->kind == 0 && shading->solid[3] <= 0) return;
    SkRect r = SkRect::MakeXYWH(x, y, width, height);
    SkPaint p = paint(shading, opacity);
    switch (shape) {
    case 1:
        if (radius > 0) {
            canvas(s)->drawRRect(SkRRect::MakeRectXY(r, radius, radius), p);
            break;
        }
        [[fallthrough]];
    case 0:
        canvas(s)->drawRect(r, p);
        break;
    case 2:
        canvas(s)->drawOval(r, p);
        break;
    }
}

bool motu_sk_fill_path(motu_sk_surface *s, const char *svg, bool even_odd, const motu_sk_shading *shading,
                       float opacity) {
    auto p = path(svg, even_odd);
    if (!p) return false;
    if (opacity <= 0) return true;
    canvas(s)->drawPath(*p, paint(shading, opacity));
    return true;
}

void motu_sk_fill_polygons(motu_sk_surface *s, const float *xy, const int *sizes, int count, bool even_odd,
                           const motu_sk_shading *shading, float opacity) {
    if (opacity <= 0 || count <= 0) return;
    if (shading->kind == 0 && shading->solid[3] <= 0) return;
    canvas(s)->drawPath(polygons(xy, sizes, count, even_odd), paint(shading, opacity));
}

void motu_sk_clip_polygons(motu_sk_surface *s, const float *xy, const int *sizes, int count, bool even_odd) {
    canvas(s)->clipPath(polygons(xy, sizes, count, even_odd), SkClipOp::kIntersect, true);
}

void motu_sk_fill_coverage(motu_sk_surface *s, int x, int y, int width, int height, const uint8_t *values,
                           const motu_sk_shading *shading, float opacity) {
    if (opacity <= 0 || width <= 0 || height <= 0) return;
    if (shading->kind == 0 && shading->solid[3] <= 0) return;
    auto mask = coverage(width, height, values);
    if (!mask) return;
    SkPaint p = paint(shading, opacity);
    // An alpha-only image drawn with a paint is the paint's colour (or shader) through its alpha. The
    // shader is read in the image's own pixels: its points scaled to device pixels, moved to the
    // image's corner.
    if (auto shader = p.refShader()) {
        SkMatrix m = SkMatrix::Scale(s->scale, s->scale);
        m.postTranslate(-float(x), -float(y));
        p.setShader(shader->makeWithLocalMatrix(m));
    }
    SkCanvas *k = canvas(s);
    k->save();
    k->resetMatrix();
    k->drawImage(mask, x, y, SkSamplingOptions(), &p);
    k->restore();
}

void motu_sk_clip_coverage(motu_sk_surface *s, int x, int y, int width, int height, const uint8_t *values) {
    SkCanvas *k = canvas(s);
    auto mask = width > 0 && height > 0 ? coverage(width, height, values) : nullptr;
    SkMatrix points = k->getLocalToDeviceAs3x3();
    k->resetMatrix();
    if (mask) {
        // Nothing outside the mask's box: decal.
        k->clipShader(mask->makeShader(SkTileMode::kDecal, SkTileMode::kDecal, SkSamplingOptions(),
                                       SkMatrix::Translate(x, y)));
    } else {
        k->clipRect(SkRect::MakeEmpty());
    }
    k->setMatrix(points);
}

void motu_sk_clip_pixels(motu_sk_surface *s, int x, int y, int width, int height) {
    SkCanvas *k = canvas(s);
    SkMatrix points = k->getLocalToDeviceAs3x3();
    k->resetMatrix();
    k->clipIRect(SkIRect::MakeXYWH(x, y, width, height));
    k->setMatrix(points);
}

void motu_sk_composite(motu_sk_surface *s, int x, int y, int width, int height, const uint8_t *rgba) {
    if (width <= 0 || height <= 0) return;
    SkImageInfo info = SkImageInfo::Make(width, height, kRGBA_8888_SkColorType, kPremul_SkAlphaType);
    auto image = SkImages::RasterFromPixmapCopy(SkPixmap(info, rgba, size_t(width) * 4));
    if (!image) return;
    SkCanvas *k = canvas(s);
    k->save();
    k->resetMatrix();
    k->drawImage(image, x, y, SkSamplingOptions(), nullptr);
    k->restore();
}

void motu_sk_begin_shadow(motu_sk_surface *s, const float color[4], float sigma, float dx, float dy,
                          float x, float y, float width, float height) {
    SkPaint layer;
    layer.setImageFilter(SkImageFilters::DropShadowOnly(dx, dy, sigma, sigma, color4(color), nullptr, nullptr));
    // The layer is where the caster draws (a point more for its antialiased edge), not the whole
    // picture: the blur runs over that area, and the shadow still reaches as far as it spreads.
    SkRect bounds = SkRect::MakeXYWH(x - 1, y - 1, width + 2, height + 2);
    canvas(s)->saveLayer(width > 0 && height > 0 ? &bounds : nullptr, &layer);
}

void motu_sk_begin_blur(motu_sk_surface *s, float sigma, float x, float y, float width, float height) {
    SkPaint layer;
    layer.setImageFilter(SkImageFilters::Blur(sigma, sigma, nullptr));
    SkRect bounds = SkRect::MakeXYWH(x - 1, y - 1, width + 2, height + 2);
    canvas(s)->saveLayer(width > 0 && height > 0 ? &bounds : nullptr, &layer);
}

void motu_sk_begin_blend(motu_sk_surface *s, int mode) {
    // In CGBlendMode's order, from the normal one.
    static const SkBlendMode modes[] = {
        SkBlendMode::kSrcOver, SkBlendMode::kMultiply, SkBlendMode::kScreen, SkBlendMode::kOverlay,
        SkBlendMode::kDarken, SkBlendMode::kLighten, SkBlendMode::kColorDodge, SkBlendMode::kColorBurn,
        SkBlendMode::kSoftLight, SkBlendMode::kHardLight, SkBlendMode::kDifference, SkBlendMode::kExclusion,
        SkBlendMode::kHue, SkBlendMode::kSaturation, SkBlendMode::kColor, SkBlendMode::kLuminosity,
        SkBlendMode::kClear, SkBlendMode::kSrc, SkBlendMode::kSrcIn, SkBlendMode::kSrcOut,
        SkBlendMode::kSrcATop, SkBlendMode::kDstOver, SkBlendMode::kDstIn, SkBlendMode::kDstOut,
        SkBlendMode::kDstATop, SkBlendMode::kXor, SkBlendMode::kSrcOver /* plus darker */, SkBlendMode::kPlus,
    };
    SkPaint layer;
    if (mode >= 0 && mode < int(std::size(modes))) layer.setBlendMode(modes[mode]);
    canvas(s)->saveLayer(nullptr, &layer);
}

void motu_sk_end_shadow(motu_sk_surface *s) { canvas(s)->restore(); }

motu_sk_typeface *motu_sk_typeface_file(const char *path, float css_weight) {
    static sk_sp<SkFontMgr> manager = SkFontMgr_New_Custom_Empty();
    auto stream = SkStream::MakeFromFile(path);
    if (!stream) return nullptr;
    SkFontArguments::VariationPosition::Coordinate weight = {SkSetFourByteTag('w', 'g', 'h', 't'), css_weight};
    SkFontArguments args;
    args.setVariationDesignPosition({&weight, 1});
    auto typeface = manager->makeFromStream(std::move(stream), args);
    if (!typeface) return nullptr;
    bool lacks = css_weight >= 600 && !typeface->isBold() && typeface->getVariationDesignParameters({}) <= 0
        && !strstr(path, "Emoji");
    // An app's own font stays as it is when it has no bold (the recording of memorize21, run 52244870549: a title
    // of one weight asked for `.heavy`).
    if (const char *brought = getenv("OPENSWIFTUI_FONTS"); lacks && brought && strstr(brought, path)) lacks = false;
    return new motu_sk_typeface{typeface, lacks};
}

void motu_sk_typeface_free(motu_sk_typeface *t) { delete t; }

void motu_sk_draw_glyphs(motu_sk_surface *s, motu_sk_typeface *t, float size, int count, const uint16_t *glyphs,
                         const float *origins, const float color[4], float opacity) {
    if (count <= 0) return;
    SkFont font(t->typeface, size);
    font.setEmbolden(t->embolden);
    font.setEdging(SkFont::Edging::kAntiAlias);
    font.setHinting(SkFontHinting::kNone);
    font.setSubpixel(false);
    font.setLinearMetrics(true);
    font.setEmbeddedBitmaps(false);
    SkTextBlobBuilder builder;
    const auto &run = builder.allocRunPos(font, count);
    for (int i = 0; i < count; i++) {
        run.glyphs[i] = glyphs[i];
        run.pos[2 * i] = origins[2 * i];
        run.pos[2 * i + 1] = origins[2 * i + 1];
    }
    SkPaint p;
    p.setAntiAlias(true);
    SkColor4f c = color4(color);
    c.fA *= opacity;
    p.setColor(c);
    // Glyph origins are device pixels: drawn without the point scale, inside the clips already set.
    SkCanvas *k = canvas(s);
    k->save();
    SkMatrix points = k->getTotalMatrix();
    if (points == SkMatrix::Scale(s->scale, s->scale)) {
        k->resetMatrix();
    } else {
        k->scale(1 / s->scale, 1 / s->scale);
    }
    k->drawTextBlob(builder.make(), 0, 0, p);
    k->restore();
}

}  // extern "C"

size_t motu_sk_encode_png(motu_sk_surface *s, int x, int y, int width, int height, bool alpha, uint8_t **out) {
    *out = nullptr;
    SkPixmap pixmap, rect;
    if (!s->surface->peekPixels(&pixmap)) return 0;
    if (!pixmap.extractSubset(&rect, SkIRect::MakeXYWH(x, y, width, height))) return 0;
    // Opaque: written as RGB, no alpha channel.
    SkPixmap opaque(rect.info().makeAlphaType(kOpaque_SkAlphaType), rect.addr(), rect.rowBytes());
    SkPngEncoder::Options options;
    options.fFilterFlags = SkPngEncoder::FilterFlag::kSub;
    options.fZLibLevel = 1;
    SkDynamicMemoryWStream stream;
    if (!SkPngEncoder::Encode(&stream, alpha ? rect : opaque, options)) return 0;
    size_t size = stream.bytesWritten();
    *out = static_cast<uint8_t *>(malloc(size));
    if (!*out) return 0;
    stream.copyTo(*out);
    return size;
}

void motu_sk_free(void *bytes) { free(bytes); }

void motu_sk_surface_clear(motu_sk_surface *s, const float background[4]) {
    SkCanvas *c = canvas(s);
    c->restoreToCount(1);
    c->resetMatrix();
    c->clear(color4(background));
    c->scale(s->scale, s->scale);
}

void motu_sk_begin_damage(motu_sk_surface *s, int x, int y, int width, int height, const float background[4]) {
    SkCanvas *c = canvas(s);
    c->save();
    // In points (the canvas is scaled), on whole device pixels: not antialiased.
    SkRect r = SkRect::MakeXYWH(x / s->scale, y / s->scale, width / s->scale, height / s->scale);
    c->clipRect(r, false);
    SkPaint paint;
    paint.setColor(color4(background));
    paint.setBlendMode(SkBlendMode::kSrc);
    c->drawRect(r, paint);
}

void motu_sk_end_damage(motu_sk_surface *s) { canvas(s)->restore(); }

#ifdef MOTU_SKIA_SVG
// Skia's text shaper asks for ICU only when it wraps text, which the SVG module does not: no ICU is linked.
namespace SkUnicodes::ICU { sk_sp<SkUnicode> Make() { return nullptr; } }
#endif

namespace {

/// Each image file decoded once, to raster pixels, for every surface and thread: a photo drawn much smaller
/// than it is, only as large as it is drawn (a JPEG is decoded at eighths of its size, many times faster, and
/// each pixel is then the mean of those it stands for); decoded again if it is later drawn larger.
/// An SVG has no pixels of its own: it is drawn at the size asked for.
sk_sp<SkImage> decoded(const char *path, float width, float height) {
    static std::mutex lock;
    struct Decoded { sk_sp<SkImage> image; bool reduced; };
    static std::unordered_map<std::string, Decoded> images;
    std::lock_guard<std::mutex> guard(lock);
    static bool registered = [] {
        SkCodecs::Register(SkPngDecoder::Decoder());
        SkCodecs::Register(SkJpegDecoder::Decoder());
        return true;
    }();
    (void)registered;
    auto found = images.find(path);
    if (found != images.end() && (!found->second.image || !found->second.reduced
                                  || (found->second.image->width() >= width && found->second.image->height() >= height))) {
        return found->second.image;
    }
    bool reduced = false;
    sk_sp<SkImage> image;
    auto data = SkData::MakeFromFileName(path);
#ifdef MOTU_SKIA_SVG
    if (data && std::string_view(path).ends_with(".svg")) {
        SkMemoryStream stream(data);
        int w = std::max(1, int(std::lround(width))), h = std::max(1, int(std::lround(height)));
        auto surface = SkSurfaces::Raster(SkImageInfo::MakeN32Premul(w, h));
        if (auto svg = SkSVGDOM::Builder().make(stream); svg && surface) {
            // Its own size maps onto the rect: `viewBox` maps itself, when it has one.
            SkSize own = svg->containerSize();
            if (svg->getRoot()->getViewBox().has_value() || own.isEmpty()) {
                svg->getRoot()->setWidth(SkSVGLength(w));
                svg->getRoot()->setHeight(SkSVGLength(h));
                svg->setContainerSize(SkSize::Make(w, h));
            } else {
                surface->getCanvas()->scale(w / own.width(), h / own.height());
            }
            svg->render(surface->getCanvas());
            image = surface->makeImageSnapshot();
            reduced = true;
        }
        data = nullptr;
    }
#endif
    if (data) {
        if (auto codec = SkCodec::MakeFromData(data)) {
            SkImageInfo info = codec->getInfo();
            // A photo stored on its side, by its Exif tag: the codec turns it upright, and is asked for it so.
            const bool turned = SkEncodedOriginSwapsWidthHeight(codec->getOrigin());
            if (turned) std::swap(width, height);
            for (int eighths = 1; eighths < 8; eighths++) {
                auto size = codec->getScaledDimensions(eighths / 8.f);
                if (size.width() >= width && size.height() >= height && size.width() < info.width()) {
                    info = info.makeDimensions(size);
                    reduced = true;
                    break;
                }
            }
            auto [img, result] = codec->getImage(turned ? info.makeWH(info.height(), info.width()) : info);
            if (img && result == SkCodec::kSuccess) image = img->makeRasterImage(nullptr);
        }
    }
    images[path] = {image, reduced};
    return image;
}

} // namespace

bool motu_sk_draw_image_file(motu_sk_surface *s, const char *path, float x, float y, float width, float height,
                             const float *tint, const float *tone, bool smooth, float opacity) {
    // The rect in device pixels, by the canvas's own transform.
    SkRect drawn = canvas(s)->getTotalMatrix().mapRect(SkRect::MakeXYWH(x, y, width, height));
    auto image = decoded(path, drawn.width(), drawn.height());
    if (!image) return false;
    if (opacity <= 0 || width <= 0 || height <= 0) return true;
    SkPaint p;
    p.setAntiAlias(true);
    p.setAlphaf(opacity);
    if (tint) p.setColorFilter(SkColorFilters::Blend(color4(tint), nullptr, SkBlendMode::kSrcIn));
    if (tone) p.setColorFilter(SkColorFilters::Matrix(tone));
    canvas(s)->drawImageRect(image, SkRect::MakeXYWH(x, y, width, height),
                             SkSamplingOptions(smooth ? SkFilterMode::kLinear : SkFilterMode::kNearest, SkMipmapMode::kNone), &p);
    return true;
}
