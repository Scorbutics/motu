package dev.motu.android

import android.system.ErrnoException
import java.io.File
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadows.ShadowLinux

/**
 * The process environment, as `android.system.Os` gives it on a device: libc's `setenv` / `getenv`.
 *
 * An app hands its native code settings through it (`Os.setenv("X", …)`, then a library's `getenv("X")`).
 * The sandbox binds none of libcore's natives for it, so a set went nowhere. With motu's native bridge
 * built (native libraries run), or in the browser once WjASM's runtime binds them ([builtin]), they are libc's own;
 * without either the sandbox's behaviour stays.
 */
object ProcessEnv {
    private val bridge = System.getProperty("motu.nativeBridge")?.takeIf { it.isNotEmpty() }?.let { File(it, "libmotu_native.so") }

    /** Set by a JVM whose own runtime binds these calls (WjASM's libandroid extension, in the browser): no bridge needed. */
    @JvmField @Volatile var builtin = false

    private val bridged: Boolean by lazy { bridge?.isFile == true && NativeLibs.loadBridge(bridge) }

    /** Whether the calls reach libc: bound by the JVM's runtime, or the bridge is built and loaded (once, by [NativeLibs] or here). */
    val real: Boolean get() = builtin || bridged

    @JvmStatic external fun set(name: String, value: String, overwrite: Boolean): Int
    @JvmStatic external fun unset(name: String): Int
    @JvmStatic external fun get(name: String): String?
    @JvmStatic external fun all(): Array<String>
}

/** libcore's Linux (what `Os` calls) with its environment calls bound to [ProcessEnv]; the rest is Robolectric's. */
@Implements(className = "libcore.io.Linux", minSdk = 26, isInAndroidSdk = false)
class ProcessEnvLinux : ShadowLinux() {
    @Implementation
    protected fun setenv(name: String, value: String, overwrite: Boolean) {
        if (!ProcessEnv.real) return
        val errno = ProcessEnv.set(name, value, overwrite)
        if (errno != 0) throw ErrnoException("setenv", errno)
    }

    @Implementation
    protected fun unsetenv(name: String) {
        if (!ProcessEnv.real) return
        val errno = ProcessEnv.unset(name)
        if (errno != 0) throw ErrnoException("unsetenv", errno)
    }

    @Implementation
    protected fun getenv(name: String): String? = if (ProcessEnv.real) ProcessEnv.get(name) else System.getenv(name)

    @Implementation
    protected fun environ(): Array<String> =
        if (ProcessEnv.real) ProcessEnv.all() else System.getenv().map { (k, v) -> "$k=$v" }.toTypedArray()
}
