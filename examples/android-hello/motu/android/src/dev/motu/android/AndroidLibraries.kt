package dev.motu.android

import java.io.File

/**
 * What answers each of Android's libraries in the renderer: bionic's C library by this machine's glibc (with
 * motu's NDK layer answering, first, where bionic's ABI differs: the `bionic_` names), Android's own libraries
 * by motu's NDK layer ([bridge], motu.gradle's build/motu/native), the rest by this machine's. An app's native
 * code may link only the NDK's libraries (Android refuses any other since 7.0), so this list is the whole
 * surface the renderer has to answer.
 *
 * ONE list, read by both of its users: [NativeLibs] hands it to motu's loader (native/loader/loader.cpp), which
 * loads a stand-in under each Android name and looks a symbol up in the host library it stands for;
 * [NativeCoverage] resolves an app's libraries against it before anything runs.
 */
object AndroidLibraries {
    fun map(bridge: File): List<Pair<String, String>> {
        val ndk = File(bridge, "libmotu_android.so").absolutePath
        return listOf(
            "libc.so" to "libc.so.6",
            "libdl.so" to "libc.so.6", // dlopen & co. are the loader's (bionic_dlopen…): glibc has the rest since 2.34
            "libstdc++.so" to File(bridge, "libmotu_stdcxx.so").absolutePath, // Android's minimal C++ runtime
            "libm.so" to "libm.so.6",
            "libz.so" to "libz.so.1",
            "liblog.so" to ndk,
            "libandroid.so" to ndk,
            "libjnigraphics.so" to ndk,
            "libaaudio.so" to ndk,
            "libOpenSLES.so" to ndk,
            "libEGL.so" to File(bridge, "libmotu_egl.so").absolutePath, // the host's EGL, with Android's window surfaces
            "libGLESv1_CM.so" to "libGLESv1_CM.so.1",
            "libGLESv2.so" to "libGLESv2.so.2",
            "libGLESv3.so" to "libGLESv2.so.2",
            "libvulkan.so" to "libvulkan.so.1",
        )
    }

    /** The map as the loader reads it: one "android-name host-library" per line. */
    fun text(bridge: File): String = map(bridge).joinToString("") { (android, here) -> "$android $here\n" }
}
