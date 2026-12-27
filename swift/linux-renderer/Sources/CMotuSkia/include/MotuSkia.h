// A small C face on Skia for the Linux renderer (MotuSkia): what a settled frame's drawing needs, and
// nothing of SwiftUI. Geometry is in points, the surface's scale maps them to device pixels; text
// is placed glyph by glyph in device pixels, where the shaper put it.
//
// The surface is Skia's CPU raster surface today. Everything drawn here is also what Skia's GPU
// backends draw (paths, shaders, image filters, glyph runs): a GPU surface is one more constructor.
#ifndef MOTU_SKIA_H
#define MOTU_SKIA_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

typedef struct motu_sk_surface motu_sk_surface;
typedef struct motu_sk_typeface motu_sk_typeface;

/// What colours a fill: one colour (count 0, `solid`), or a gradient of `count` stops.
typedef struct {
    /// 0 solid, 1 linear (x0,y0 → x1,y1), 2 radial (centre x0,y0; radii r0 → r1; vertical radius
    /// `aspect` times the horizontal), 3 angular (centre x0,y0; a0 → a1 radians clockwise on screen).
    int kind;
    float solid[4];
    float x0, y0, x1, y1;
    float r0, r1, aspect;
    float a0, a1;
    int count;
    /// `count` locations, then `count` colours of 4 components (not premultiplied).
    const float *locations;
    const float *colors;
} motu_sk_shading;

/// An opaque picture of `width` × `height` device pixels, `scale` of them to a point, filled with `background`.
motu_sk_surface *motu_sk_surface_raster(int width, int height, float scale, const float background[4]);
/// Draws on `base`'s own pixels, only in rows `y` … `y + height` (device pixels): one per thread, the
/// rows apart, each draws its share of one picture at once. What is drawn is placed, blended and blurred
/// as on `base` (a shadow reads what is cast beyond the rows). Freed before `base`.
motu_sk_surface *motu_sk_surface_rows(motu_sk_surface *base, int y, int height);
void motu_sk_surface_free(motu_sk_surface *surface);
/// Paints the whole picture `background` again, as a new surface starts (clip and transform reset).
void motu_sk_surface_clear(motu_sk_surface *surface, const float background[4]);

/// The picture as RGB bytes, row after row (`width * height * 3`).
void motu_sk_surface_read_rgb(motu_sk_surface *surface, uint8_t *out);

/// The rectangle (device pixels, inside the picture) as RGBA bytes, row after row (`width * height * 4`).
void motu_sk_surface_read_rgba(motu_sk_surface *surface, int x, int y, int width, int height, uint8_t *out);

/// Until the matching `motu_sk_end_damage`, draws only in the rectangle (device pixels), which is made
/// `background` first: a live frame redrawn where it changed, over the one before.
void motu_sk_begin_damage(motu_sk_surface *surface, int x, int y, int width, int height, const float background[4]);
void motu_sk_end_damage(motu_sk_surface *surface);

/// The rectangle (device pixels) as a PNG of RGB pixels, or of RGBA ones (`alpha`), for a LIVE frame: Sub filter and zlib level 1
/// (fast, not small). `*out` is malloc'd (free with `motu_sk_free`); returns its size, 0 on failure.
size_t motu_sk_encode_png(motu_sk_surface *surface, int x, int y, int width, int height, bool alpha, uint8_t **out);
void motu_sk_free(void *bytes);

void motu_sk_save(motu_sk_surface *surface);
void motu_sk_restore(motu_sk_surface *surface);
/// Draws what follows, until the matching restore, taken by `m` (a, b, c, d, tx, ty, in points).
void motu_sk_concat(motu_sk_surface *surface, const float m[6]);
/// The same by a projection: the rows of `m`, for a point as a row (x, y, 1).
void motu_sk_project(motu_sk_surface *surface, const float m[9]);

/// Draws only inside `svg` (absolute M L Q C Z, points), antialiased, until the matching restore.
/// False when the path data cannot be read (nothing is clipped then).
bool motu_sk_clip_path(motu_sk_surface *surface, const char *svg, bool even_odd);

/// Fills: `shape` 0 rect, 1 rounded rect of `radius`, 2 ellipse, in the rect (points).
void motu_sk_fill_shape(motu_sk_surface *surface, int shape, float x, float y, float width, float height,
                        float radius, const motu_sk_shading *shading, float opacity);
/// Fills `svg` (points). False when the path data cannot be read.
bool motu_sk_fill_path(motu_sk_surface *surface, const char *svg, bool even_odd,
                       const motu_sk_shading *shading, float opacity);

/// Polygons (points): `count` polygons, polygon i of `sizes[i]` points, their (x, y) one after the
/// other in `xy`. Curves come already flattened, as MotuRaster flattens them, so both draw the
/// same edges.
void motu_sk_fill_polygons(motu_sk_surface *surface, const float *xy, const int *sizes, int count, bool even_odd,
                           const motu_sk_shading *shading, float opacity);
void motu_sk_clip_polygons(motu_sk_surface *surface, const float *xy, const int *sizes, int count, bool even_odd);

/// Coverage computed elsewhere (MotuRaster's own rule, the one measured against the oracle): `values`
/// (0…255, `width` × `height`, row after row) at device pixel (x, y). Fills it with `shading`, or
/// clips to it until the matching restore.
void motu_sk_fill_coverage(motu_sk_surface *surface, int x, int y, int width, int height, const uint8_t *values,
                           const motu_sk_shading *shading, float opacity);
void motu_sk_clip_coverage(motu_sk_surface *surface, int x, int y, int width, int height, const uint8_t *values);
/// The same, a rectangle of whole device pixels.
void motu_sk_clip_pixels(motu_sk_surface *s, int x, int y, int width, int height);

/// Puts pixels computed elsewhere (MotuRaster) on the surface: `width` × `height` RGBA bytes at device
/// pixel (x, y), row after row; where alpha is 255 the pixel is replaced, where it is 0 left as it is.
void motu_sk_composite(motu_sk_surface *surface, int x, int y, int width, int height, const uint8_t *rgba);

/// What is drawn until the matching `motu_sk_end_shadow` casts a shadow and is not itself drawn: its
/// coverage moved by (dx, dy) and blurred by a Gaussian of `sigma` points, in `color`.
/// `x y width height` (points) bound what the caster draws: the layer the shadow is made from is that
/// big (none given, width or height 0: the whole picture).
void motu_sk_begin_shadow(motu_sk_surface *surface, const float color[4], float sigma, float dx, float dy,
                          float x, float y, float width, float height);
void motu_sk_end_shadow(motu_sk_surface *surface);
/// What is drawn until the matching `motu_sk_end_shadow` is drawn blurred by a Gaussian of `sigma` points;
/// all of it in the rect (points), where one is given (a width and a height above 0).
/// (motu_sk_begin_blend: blended with what is there, by Core Graphics's number of the mode.)
void motu_sk_begin_blend(motu_sk_surface *surface, int mode);
void motu_sk_begin_blur(motu_sk_surface *surface, float sigma, float x, float y, float width, float height);

/// Draws the image file at `path` (PNG or JPEG, decoded once and kept) stretched to the rect
/// (points), smoothly sampled or by its nearest pixels, times `opacity`; when `tint` is given, as a template: its alpha in
/// `tint`; its colours taken by `tone`, when given (4 rows of 5: red, green, blue, alpha, one). False when the file cannot be decoded (nothing is drawn).
bool motu_sk_draw_image_file(motu_sk_surface *surface, const char *path, float x, float y, float width,
                             float height, const float *tint, const float *tone, bool smooth, float opacity);

/// A font file at a weight (CSS 100…900 on its `wght` axis, when it has one); NULL if it cannot be read.
motu_sk_typeface *motu_sk_typeface_file(const char *path, float css_weight);
void motu_sk_typeface_free(motu_sk_typeface *typeface);

/// Draws `count` glyphs of `typeface` at `size` device pixels, each at its origin (x, y) in device
/// pixels, unhinted, antialiased, in `color` times `opacity`.
void motu_sk_draw_glyphs(motu_sk_surface *surface, motu_sk_typeface *typeface, float size, int count,
                         const uint16_t *glyphs, const float *origins, const float color[4], float opacity);

#ifdef __cplusplus
}
#endif

#endif
