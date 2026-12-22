// What MotuKmpRuntime.kt exports: the app-independent half of the bridge.
#ifndef MOTU_KMP_RUNTIME_H
#define MOTU_KMP_RUNTIME_H
#include <stdbool.h>
#include <stdint.h>
typedef void *_Nullable MotuHandle;
typedef void (*MotuReport)(void *_Nullable context, int32_t what, MotuHandle value, MotuHandle next);
void motu_kt_dispose(MotuHandle);
MotuHandle motu_kt_retain(MotuHandle);
bool motu_kt_equals(MotuHandle, MotuHandle);
int32_t motu_kt_hash(MotuHandle);
MotuHandle motu_kt_describe(MotuHandle);
MotuHandle motu_kt_string(const void *_Nullable bytes, int32_t size);
MotuHandle motu_kt_string_bytes(MotuHandle);
MotuHandle motu_kt_bytes(const void *_Nullable bytes, int32_t size);
int32_t motu_kt_bytes_size(MotuHandle);
void motu_kt_bytes_read(MotuHandle, void *_Nullable into);
void motu_kt_bytes_set(MotuHandle, int32_t index, int8_t value);
MotuHandle motu_kt_list_new(int32_t kind);
void motu_kt_list_add(MotuHandle list, MotuHandle item);
void motu_kt_map_put(MotuHandle map, MotuHandle key, MotuHandle value);
MotuHandle motu_kt_items(MotuHandle);
int32_t motu_kt_items_size(MotuHandle);
MotuHandle motu_kt_item(MotuHandle, int32_t index);
MotuHandle motu_kt_box(int32_t kind, int64_t integer, double real);
int32_t motu_kt_kind(MotuHandle);
int64_t motu_kt_integer(MotuHandle);
double motu_kt_real(MotuHandle);
MotuHandle motu_kt_enum_name(MotuHandle);
int32_t motu_kt_enum_ordinal(MotuHandle);
MotuHandle motu_kt_message(MotuHandle);
MotuHandle motu_kt_stack(MotuHandle);
void motu_kt_next(MotuHandle);
void motu_kt_cancel(MotuHandle);
#endif
