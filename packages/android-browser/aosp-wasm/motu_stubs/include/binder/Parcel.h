// The wasm build has no Binder: what androidfw/CursorWindow.h needs to declare its Parcel functions.
#pragma once
namespace android {
class Parcel;
}
