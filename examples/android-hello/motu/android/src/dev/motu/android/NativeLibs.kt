package dev.motu.android

import java.io.File
import java.io.RandomAccessFile
import java.lang.reflect.Method
import java.lang.reflect.Modifier
import java.nio.ByteOrder
import java.nio.channels.FileChannel

/**
 * The app's Android native libraries — its own and its dependencies' — in the renderer's JVM, as
 * `System.loadLibrary` loads them on a device. The app's call is the JVM's own: motu.gradle puts a stand-in
 * for each of the app's libraries on `java.library.path` (native/standin.c, under the library's name), and its
 * JNI_OnLoad lands in [load] with the class loader of the class that called loadLibrary — the app's.
 *
 * The real library is bionic's, so the desktop's loader cannot load it: bionic_translation's linker does
 * (`-Dmotu.bionic`, the folder it was built in), with motu's NDK layer answering the Android libraries it
 * links (`-Dmotu.nativeBridge`: libmotu_native.so, libmotu_android.so). Then, as on Android: the library's
 * JNI_OnLoad runs, and its exported Java_* functions become the app's native methods. A library that does not
 * load throws the app's UnsatisfiedLinkError, as on a device.
 */
object NativeLibs {
    private val dirs = (System.getProperty("motu.nativeLibs") ?: "").split(File.pathSeparator).filter { it.isNotEmpty() }.map(::File)
    private val bionic = System.getProperty("motu.bionic")?.takeIf { it.isNotEmpty() }?.let(::File)
    private val bridge = System.getProperty("motu.nativeBridge")?.takeIf { it.isNotEmpty() }?.let(::File)

    @JvmStatic private external fun init(linker: String, dataDirs: String, libPath: String, ndkLib: String,
                                         ndk: Class<*>, log: Class<*>): String?
    @JvmStatic private external fun open(name: String): Long
    @JvmStatic private external fun error(): String
    @JvmStatic private external fun onLoad(handle: Long): Int
    @JvmStatic private external fun bind(target: Class<*>, name: String, sig: String, handle: Long, symbol: String): Boolean

    private val loaded = HashMap<String, Long>()
    private var started: String? = null // null: not yet; "": running; otherwise why it cannot

    /** From the stand-in's JNI_OnLoad: the app is loading [file] (lib<name>.so). */
    private var bridgeLoaded = false

    /** motu's JNI bridge, loaded once in this class loader (a second System.load from another class would fail). */
    @Synchronized fun loadBridge(file: File): Boolean {
        if (!bridgeLoaded) { System.load(file.absolutePath); bridgeLoaded = true }
        return true
    }

    @JvmStatic @Synchronized fun load(file: String) {
        if (file in loaded) return
        val path = dirs.map { File(it, file) }.firstOrNull { it.isFile }
            ?: throw UnsatisfiedLinkError("motu: $file is not among the app's native libraries (${dirs.joinToString()})")
        start()?.let { throw UnsatisfiedLinkError("motu: the app loads $file, and the renderer cannot load Android libraries: $it") }
        val t0 = System.nanoTime()
        val handle = open(file)
        if (handle == 0L) throw UnsatisfiedLinkError("motu: $file: ${error()}")
        loaded[file] = handle
        val version = onLoad(handle)
        val unbound = javaSymbols(path).filterNot { bindSymbol(handle, it) }
        note("$file loaded in ${(System.nanoTime() - t0) / 1_000_000} ms" +
            (if (version >= 0) ", JNI_OnLoad ${"0x%x".format(version)}" else "") +
            (if (unbound.isEmpty()) "" else "; no Java method for ${unbound.joinToString()}"))
    }

    private fun note(line: String) = android.util.Log.i("motu-native", line).also { println("motu native: $line") }

    /** Starts the linker once; null when it runs, otherwise why it cannot. */
    private fun start(): String? {
        started?.let { return it.ifEmpty { null } }
        val why = when {
            bionic == null || !File(bionic, "libdl_bio.so.0").isFile -> "no bionic_translation build (-Dmotu.bionic=$bionic)"
            bridge == null || !File(bridge, "libmotu_native.so").isFile -> "motu's native bridge is not built (-Dmotu.nativeBridge=$bridge)"
            else -> {
                loadBridge(File(bridge, "libmotu_native.so"))
                val ndk = File(bridge, "libmotu_android.so").absolutePath
                init(File(bionic, "libdl_bio.so.0").absolutePath, dataDirs(ndk), dirs.joinToString(":") { it.absolutePath }, ndk,
                    Ndk::class.java, android.util.Log::class.java)
            }
        }
        started = why ?: ""
        return why
    }

    /**
     * The linker's map from each Android library to what answers it here, where it reads it
     * (a `.cfg` file in `<dir>/bionic_translation/cfg.d`, `<dir>` on XDG_DATA_DIRS): bionic's C libraries by bionic_translation's,
     * Android's own by motu's NDK layer, the rest by this machine's.
     */
    private fun dataDirs(ndk: String): String {
        val dir = java.nio.file.Files.createTempDirectory("motu-bionic").toFile().apply { deleteOnExit() }
        val cfg = File(dir, "bionic_translation/cfg.d").apply { mkdirs() }
        File(cfg, "motu.cfg").apply { deleteOnExit() }.writeText(listOf(
            "libc.so" to File(bionic, "libc_bio.so.0").absolutePath,
            "libstdc++.so" to File(bionic, "libstdc++_bio.so.0").absolutePath,
            "libm.so" to "libm.so.6",
            "libz.so" to "libz.so.1",
            "liblog.so" to ndk,
            "libandroid.so" to ndk,
            "libOpenSLES.so" to ndk,
            "libEGL.so" to File(bridge, "libmotu_egl.so").absolutePath, // the host's EGL, with Android's window surfaces
            "libGLESv1_CM.so" to "libGLESv1_CM.so.1",
            "libGLESv2.so" to "libGLESv2.so.2",
            "libGLESv3.so" to "libGLESv2.so.2",
            "libvulkan.so" to "libvulkan.so.1",
        ).joinToString("") { (android, here) -> "${android.padEnd(20)}$here\n" })
        return listOf(dir.absolutePath, System.getenv("XDG_DATA_DIRS") ?: "/usr/local/share:/usr/share").joinToString(":")
    }

    /** The library's exported Java_* names, from its ELF .dynsym. */
    fun javaSymbols(file: File): List<String> = RandomAccessFile(file, "r").use { raf ->
        val elf = raf.channel.map(FileChannel.MapMode.READ_ONLY, 0, raf.length()).order(ByteOrder.LITTLE_ENDIAN)
        if (elf.getInt(0) != 0x464c457f || elf.get(4).toInt() != 2) return emptyList() // ELF64 only
        val shoff = elf.getLong(0x28).toInt(); val shentsize = elf.getShort(0x3A).toInt(); val shnum = elf.getShort(0x3C).toInt()
        fun section(i: Int) = shoff + i * shentsize
        val out = ArrayList<String>()
        for (i in 0 until shnum) {
            val s = section(i)
            if (elf.getInt(s + 4) != 11) continue // SHT_DYNSYM
            val symOff = elf.getLong(s + 0x18).toInt(); val symSize = elf.getLong(s + 0x20).toInt(); val entSize = elf.getLong(s + 0x38).toInt()
            val strOff = elf.getLong(section(elf.getInt(s + 0x28)) + 0x18).toInt()
            for (sym in symOff until symOff + symSize step entSize) {
                if (elf.getShort(sym + 6).toInt() == 0) continue // undefined: another library's
                var at = strOff + elf.getInt(sym)
                val name = StringBuilder()
                while (true) { val b = elf.get(at++).toInt(); if (b == 0) break; name.append(b.toChar()) }
                if (name.startsWith("Java_")) out += name.toString()
            }
        }
        out
    }

    /**
     * JNI's name mangling undone, in one scan: `_1` '_', `_2` ';', `_3` '[', `_0xxxx` a char, `__` the start of
     * the argument descriptors (an overloaded method's), any other `_` a '/'. Returns the class/method path
     * and the arguments as a descriptor, or null when the name carries none.
     */
    private fun unmangle(s: String): Pair<String, String?> {
        val path = StringBuilder(); var args: StringBuilder? = null; var i = 0
        while (i < s.length) {
            val out = args ?: path
            val ch = s[i]
            if (ch != '_') { out.append(ch); i++; continue }
            when (s.getOrNull(i + 1)) {
                '1' -> { out.append('_'); i += 2 }
                '2' -> { out.append(';'); i += 2 }
                '3' -> { out.append('['); i += 2 }
                '0' -> { out.append(s.substring(i + 2, i + 6).toInt(16).toChar()); i += 6 }
                '_' -> if (args == null) { args = StringBuilder(); i += 2 } else { out.append('/'); i++ }
                else -> { out.append('/'); i++ }
            }
        }
        return path.toString() to args?.let { "($it)" }
    }

    /** Java_<class>_<method>[__<argument descriptors>], bound to the app's native method of that name (and arguments). */
    private fun bindSymbol(handle: Long, symbol: String): Boolean {
        val (path, args) = unmangle(symbol.removePrefix("Java_"))
        val cls = try { Class.forName(path.substringBeforeLast('/').replace('/', '.'), false, NativeLibs::class.java.classLoader) }
            catch (e: ClassNotFoundException) { return false } catch (e: LinkageError) { return false }
        val name = path.substringAfterLast('/')
        val method = cls.declaredMethods.filter { it.name == name && Modifier.isNative(it.modifiers) }
            .singleOrNull { args == null || signature(it).startsWith(args) } ?: return false
        return bind(cls, name, signature(method), handle, symbol)
    }

    private fun signature(m: Method) = m.parameterTypes.joinToString("", "(", ")") { descriptor(it) } + descriptor(m.returnType)
    private fun descriptor(c: Class<*>): String = when {
        c == Void.TYPE -> "V"; c == java.lang.Boolean.TYPE -> "Z"; c == java.lang.Byte.TYPE -> "B"; c == java.lang.Character.TYPE -> "C"
        c == java.lang.Short.TYPE -> "S"; c == Integer.TYPE -> "I"; c == java.lang.Long.TYPE -> "J"; c == java.lang.Float.TYPE -> "F"
        c == java.lang.Double.TYPE -> "D"; c.isArray -> "[" + descriptor(c.componentType)
        else -> "L" + c.name.replace('.', '/') + ";"
    }
}
