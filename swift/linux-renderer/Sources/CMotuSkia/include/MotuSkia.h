// A small C face on Skia for the Linux renderer (MotuSkia): what a settled frame's drawing needs, and
// nothing of SwiftUI. Geometry is in points, the surface's scale maps them to device pixels; text
// is placed glyph by glyph in device pixels, where the shaper put it.
//
// The surface is Skia's CPU raster surface today. Everything drawn here is also what Skia's GPU
// backends draw (paths, shaders, image filters, glyph runs): a GPU surface is one more constructor.
#ifndef MOTU_SKIA_H
#define MOTU_SKIA_H

#include <stdbool.h>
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
void motu_sk_surface_free(motu_sk_surface *surface);

/// The picture as RGB bytes, row after row (`width * height * 3`).
void motu_sk_surface_read_rgb(motu_sk_surface *surface, uint8_t *out);

void motu_sk_save(motu_sk_surface *surface);
void motu_sk_restore(motu_sk_surface *surface);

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

/// Puts pixels computed elsewhere (MotuRaster) on the surface: `width` × `height` RGBA bytes at device
/// pixel (x, y), row after row; where alpha is 255 the pixel is replaced, where it is 0 left as it is.
void motu_sk_composite(motu_sk_surface *surface, int x, int y, int width, int height, const uint8_t *rgba);

/// What is drawn until the matching `motu_sk_end_shadow` casts a shadow and is not itself drawn: its
/// coverage moved by (dx, dy) and blurred by a Gaussian of `sigma` points, in `color`.
void motu_sk_begin_shadow(motu_sk_surface *surface, const float color[4], float sigma, float dx, float dy);
void motu_sk_end_shadow(motu_sk_surface *surface);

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
