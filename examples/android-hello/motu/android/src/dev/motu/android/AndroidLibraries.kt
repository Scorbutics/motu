package dev.motu.android

import java.io.File

/**
 * What answers each of Android's libraries in the renderer: bionic's C libraries by bionic_translation's
 * ([bionic], the folder it was built in), Android's own by motu's NDK layer ([bridge], motu.gradle's
 * build/motu/native), the rest by this machine's. An app's native code may link only the NDK's libraries
 * (Android refuses any other since 7.0), so this list is the whole surface the renderer has to answer.
 *
 * ONE list, read by both of its users: [NativeLibs] writes it as the linker's cfg, [NativeCoverage]
 * resolves an app's libraries against it before anything runs.
 */
object AndroidLibraries {
    fun map(bionic: File, bridge: File): List<Pair<String, String>> {
        val ndk = File(bridge, "libmotu_android.so").absolutePath
        return listOf(
            "libc.so" to File(bionic, "libc_bio.so.0").absolutePath,
            "libstdc++.so" to File(bionic, "libstdc++_bio.so.0").absolutePath,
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

    /** Answered by the linker itself (its libdl), never through the cfg: for [NativeCoverage] only. */
    fun builtIn(bionic: File): List<Pair<String, String>> = listOf("libdl.so" to File(bionic, "libdl_bio.so.0").absolutePath)
}
