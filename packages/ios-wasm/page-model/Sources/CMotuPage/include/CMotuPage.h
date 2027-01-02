// What the page does for an app's lagoon (packages/ios-wasm/lagoon/engine-worker.js).
#ifndef MOTU_PAGE_H
#define MOTU_PAGE_H
#include <stdint.h>
#define MOTU_PAGE(name) __attribute__((import_module("motu_page"), import_name(#name)))
int32_t motu_page_has(const void *_Nullable name, int32_t size) MOTU_PAGE(has);
void motu_page_run(int32_t id, const void *_Nullable name, int32_t size, const float *_Nullable numbers, int32_t count) MOTU_PAGE(run);
void motu_page_picture(int32_t id, const void *_Nullable bytes, int32_t size) MOTU_PAGE(picture);
#endif
