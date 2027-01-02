// What MotuKmpRuntime.kt exports: the app-independent half of the bridge.
#ifndef MOTU_KMP_RUNTIME_H
#define MOTU_KMP_RUNTIME_H
#include <stdbool.h>
#include <stdint.h>
// In a page the Kotlin is a WebAssembly module of its own: its functions are this one's imports.
#ifdef __wasm__
#define MOTU_KMP(name) __attribute__((import_module("motu_kmp"), import_name(#name)))
#else
#define MOTU_KMP(name)
#endif
typedef void *_Nullable MotuHandle;
typedef void (*MotuReport)(void *_Nullable context, int32_t what, MotuHandle value, MotuHandle next);
void motu_kt_dispose(MotuHandle) MOTU_KMP(motu_kt_dispose);
MotuHandle motu_kt_retain(MotuHandle) MOTU_KMP(motu_kt_retain);
bool motu_kt_equals(MotuHandle, MotuHandle) MOTU_KMP(motu_kt_equals);
int32_t motu_kt_hash(MotuHandle) MOTU_KMP(motu_kt_hash);
MotuHandle motu_kt_describe(MotuHandle) MOTU_KMP(motu_kt_describe);
MotuHandle motu_kt_string(const void *_Nullable bytes, int32_t size) MOTU_KMP(motu_kt_string);
MotuHandle motu_kt_string_bytes(MotuHandle) MOTU_KMP(motu_kt_string_bytes);
MotuHandle motu_kt_bytes(const void *_Nullable bytes, int32_t size) MOTU_KMP(motu_kt_bytes);
int32_t motu_kt_bytes_size(MotuHandle) MOTU_KMP(motu_kt_bytes_size);
void motu_kt_bytes_read(MotuHandle, void *_Nullable into) MOTU_KMP(motu_kt_bytes_read);
void motu_kt_bytes_set(MotuHandle, int32_t index, int8_t value) MOTU_KMP(motu_kt_bytes_set);
// Arrays of 32-bit numbers, by their kind: 26 IntArray, 27 FloatArray.
MotuHandle motu_kt_numbers(int32_t kind, const void *_Nullable numbers, int32_t count) MOTU_KMP(motu_kt_numbers);
int32_t motu_kt_numbers_size(MotuHandle) MOTU_KMP(motu_kt_numbers_size);
void motu_kt_numbers_read(MotuHandle, void *_Nullable into) MOTU_KMP(motu_kt_numbers_read);
double motu_kt_numbers_get(MotuHandle, int32_t index) MOTU_KMP(motu_kt_numbers_get);
void motu_kt_numbers_set(MotuHandle, int32_t index, double value) MOTU_KMP(motu_kt_numbers_set);
MotuHandle motu_kt_list_new(int32_t kind) MOTU_KMP(motu_kt_list_new);
void motu_kt_list_add(MotuHandle list, MotuHandle item) MOTU_KMP(motu_kt_list_add);
void motu_kt_map_put(MotuHandle map, MotuHandle key, MotuHandle value) MOTU_KMP(motu_kt_map_put);
MotuHandle motu_kt_items(MotuHandle) MOTU_KMP(motu_kt_items);
int32_t motu_kt_items_size(MotuHandle) MOTU_KMP(motu_kt_items_size);
MotuHandle motu_kt_item(MotuHandle, int32_t index) MOTU_KMP(motu_kt_item);
MotuHandle motu_kt_box(int32_t kind, int64_t integer, double real) MOTU_KMP(motu_kt_box);
int32_t motu_kt_kind(MotuHandle) MOTU_KMP(motu_kt_kind);
int64_t motu_kt_integer(MotuHandle) MOTU_KMP(motu_kt_integer);
double motu_kt_real(MotuHandle) MOTU_KMP(motu_kt_real);
MotuHandle motu_kt_enum_name(MotuHandle) MOTU_KMP(motu_kt_enum_name);
int32_t motu_kt_enum_ordinal(MotuHandle) MOTU_KMP(motu_kt_enum_ordinal);
MotuHandle motu_kt_message(MotuHandle) MOTU_KMP(motu_kt_message);
MotuHandle motu_kt_stack(MotuHandle) MOTU_KMP(motu_kt_stack);
void motu_kt_next(MotuHandle) MOTU_KMP(motu_kt_next);
void motu_kt_cancel(MotuHandle) MOTU_KMP(motu_kt_cancel);
#endif
