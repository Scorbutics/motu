#include <zlib.h>
// deflateInit2 and inflateInit2 are macros. (A negative window: DEFLATE alone, no zlib header.)
static inline int motu_deflate_start(z_stream *s) { return deflateInit2(s, 5, Z_DEFLATED, -15, 8, Z_DEFAULT_STRATEGY); }
static inline int motu_inflate_start(z_stream *s) { return inflateInit2(s, -15); }
