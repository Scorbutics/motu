package dev.motu.android

import java.io.File
import java.nio.ByteBuffer
import java.nio.ByteOrder
import java.util.zip.ZipFile
import kotlin.system.exitProcess

/**
 * Before an app's native code runs in the renderer: does every library it ships find every library and
 * symbol it links? Read from the ELF files alone — nothing is loaded — and resolved the way
 * bionic_translation's linker resolves a relocation (linker.c, apkenv_reloc_library):
 *
 *   1. `bionic_<name>` anywhere in the process: the shim's translation of a bionic function, or motu's;
 *   2. `<name>` in the app's own libraries the library links (libc++_shared.so and the like);
 *   3. `<name>` anywhere in the process: this machine's glibc, Mesa, … and motu's NDK layer;
 *   4. a `gl*` name the GL driver may still answer through eglGetProcAddress, only known when it runs;
 *   5. a weak reference, left unset as on Android.
 *
 * What answers each Android library is [AndroidLibraries] — the same list the linker is given.
 * A symbol that resolves nowhere ends the app the moment it is called (or, for data, when it loads):
 * the check names each one, with the Android library it was linked against, so the list of what is
 * missing across real apps is the order the NDK layer is written in.
 *
 *   0  every library and symbol is answered
 *   1  something is not (a symbol, a library, or no build for this machine's ABI)
 *   2  the check could not run (no bionic_translation build, no NDK layer, an unreadable library)
 *
 * Run: motu.gradle's `motuNativeCoverage` (the app's own libraries, or -Pmotu.apk=<file>), or
 * `java -cp <motu/android/build/classpath.txt> dev.motu.android.NativeCoverage <apk|dir|.so>… [--json]`.
 */
object NativeCoverage {
    // ---- ELF ---------------------------------------------------------------------------------------

    class Sym(val name: String, val weak: Boolean, val func: Boolean, val from: String?)

    /** A shared object's dynamic surface, from its section headers. */
    class Elf(val name: String, bytes: ByteArray) {
        val machine: Int
        val is64: Boolean
        var soname: String? = null; private set
        val needed = ArrayList<String>()
        val defined = HashSet<String>()
        val undefined = ArrayList<Sym>()
        /** Why the dynamic surface could not be read, or null. */
        var unreadable: String? = null; private set

        init {
            val b = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN)
            require(bytes.size > 64 && b.getInt(0) == 0x464c457f) { "$name is not an ELF file" }
            is64 = bytes[4].toInt() == 2
            machine = b.getShort(18).toInt() and 0xffff
            if (is64) read(b) else unreadable = "32-bit"
        }

        private fun read(b: ByteBuffer) {
            val shoff = b.getLong(0x28).toInt(); val shentsize = b.getShort(0x3A).toInt(); val shnum = b.getShort(0x3C).toInt() and 0xffff
            if (shoff == 0 || shnum == 0) { unreadable = "no section headers"; return }
            fun sh(i: Int) = shoff + i * shentsize
            fun type(i: Int) = b.getInt(sh(i) + 4)
            fun off(i: Int) = b.getLong(sh(i) + 0x18).toInt()
            fun size(i: Int) = b.getLong(sh(i) + 0x20).toInt()
            fun link(i: Int) = b.getInt(sh(i) + 0x28)
            fun info(i: Int) = b.getInt(sh(i) + 0x2C)
            fun str(table: Int, at: Int): String {
                var p = off(table) + at
                val s = StringBuilder()
                while (true) { val c = b.get(p++).toInt(); if (c == 0) break; s.append(c.toChar()) }
                return s.toString()
            }
            val sections = 0 until shnum
            val dynsym = sections.firstOrNull { type(it) == 11 } ?: run { unreadable = "no .dynsym"; return }
            val versym = sections.firstOrNull { type(it) == 0x6fffffff }
            // .gnu.version_r: the library each version index was linked against (LIBC → libc.so, …)
            val fileOf = HashMap<Int, String>()
            sections.firstOrNull { type(it) == 0x6ffffffe }?.let { vr ->
                var at = off(vr)
                repeat(info(vr)) {
                    val file = str(link(vr), b.getInt(at + 4))
                    var aux = at + b.getInt(at + 8)
                    repeat(b.getShort(at + 2).toInt()) {
                        fileOf[b.getShort(aux + 6).toInt() and 0x7fff] = file
                        aux += b.getInt(aux + 12)
                    }
                    at += b.getInt(at + 12)
                }
            }
            val strtab = link(dynsym)
            val count = size(dynsym) / 24
            for (i in 1 until count) {
                val s = off(dynsym) + i * 24
                val bind = (b.get(s + 4).toInt() and 0xff) shr 4
                val kind = b.get(s + 4).toInt() and 0xf
                if (bind != 1 && bind != 2 && bind != 10) continue // GLOBAL, WEAK, GNU_UNIQUE
                val name = str(strtab, b.getInt(s)).ifEmpty { continue }
                val version = versym?.let { b.getShort(off(it) + i * 2).toInt() and 0xffff } ?: 1
                if ((b.getShort(s + 6).toInt() and 0xffff) == 0) {
                    undefined += Sym(name, bind == 2, kind == 2 || kind == 10, fileOf[version and 0x7fff])
                } else if (version and 0x8000 == 0 && (b.get(s + 5).toInt() and 3).let { it == 0 || it == 3 }) {
                    defined += name // default or protected visibility, the default version: what dlsym finds
                }
            }
            sections.filter { type(it) == 6 }.forEach { dyn -> // .dynamic
                var at = off(dyn)
                while (at < off(dyn) + size(dyn)) {
                    when (b.getLong(at)) {
                        0L -> break
                        1L -> needed += str(link(dyn), b.getLong(at + 8).toInt())
                        14L -> soname = str(link(dyn), b.getLong(at + 8).toInt())
                    }
                    at += 16
                }
            }
        }
    }

    // ---- what the app ships ------------------------------------------------------------------------

    private const val EM_X86_64 = 62
    private const val EM_AARCH64 = 183
    private val ABIS = mapOf("x86_64" to EM_X86_64, "arm64-v8a" to EM_AARCH64, "x86" to 3, "armeabi-v7a" to 40, "armeabi" to 40)

    /** The Android ABI this machine runs natively: the one whose libraries the renderer can load. */
    val hostAbi: String = when (System.getProperty("os.arch")) { "aarch64", "arm64" -> "arm64-v8a"; else -> "x86_64" }

    /** An app's native libraries: per ABI, its library names; the bytes for [hostAbi]'s only. */
    class Shipped(val source: String) {
        val abis = sortedMapOf<String, MutableList<String>>()
        val libs = LinkedHashMap<String, Elf>()
        fun add(abi: String, name: String, bytes: () -> ByteArray) {
            abis.getOrPut(abi) { ArrayList() } += name
            if (abi == hostAbi) libs[name] = Elf(name, bytes())
        }
    }

    private val LIB = Regex("""(?:^|/)lib/([^/]+)/([^/]+\.so)$""")

    fun shipped(path: File): Shipped {
        val out = Shipped(path.path)
        when {
            path.isFile && path.name.endsWith(".so") -> {
                val bytes = path.readBytes()
                val m = ByteBuffer.wrap(bytes).order(ByteOrder.LITTLE_ENDIAN).getShort(18).toInt()
                out.add(ABIS.entries.firstOrNull { it.value == m }?.key ?: "machine $m", path.name) { bytes }
            }
            path.isFile -> ZipFile(path).use { zip -> // .apk, .aab (base/lib/…), .apks, .zip
                for (e in zip.entries()) {
                    val m = LIB.find(e.name) ?: continue
                    out.add(m.groupValues[1], m.groupValues[2]) { zip.getInputStream(e).readBytes() }
                }
            }
            path.isDirectory -> {
                // merged_native_libs' out/ (lib/<abi>/), an extracted APK, or a lib/<abi> folder itself
                val abiDirs = path.walkTopDown().maxDepth(3).filter { it.isDirectory && it.name in ABIS && it.parentFile.name == "lib" }.toList()
                    .ifEmpty { if (path.name in ABIS) listOf(path) else emptyList() }
                if (abiDirs.isNotEmpty()) abiDirs.forEach { d ->
                    d.listFiles { f -> f.name.endsWith(".so") }!!.sorted().forEach { f -> out.add(d.name, f.name) { f.readBytes() } }
                } else path.listFiles { f -> f.name.endsWith(".so") }!!.sorted().forEach { f -> shipped(f).let { s ->
                    s.abis.forEach { (abi, names) -> names.forEach { n -> out.add(abi, n) { f.readBytes() } } } } }
            }
            else -> throw IllegalArgumentException("${path.path}: no such file")
        }
        return out
    }

    // ---- what answers it here ----------------------------------------------------------------------

    /** This machine's libraries by soname, as its dynamic loader finds them. */
    private val hostLibs: Map<String, File> by lazy {
        val found = LinkedHashMap<String, File>()
        val ldconfig = listOf("/sbin/ldconfig", "/usr/sbin/ldconfig", "/usr/bin/ldconfig").firstOrNull { File(it).canExecute() }
        (System.getenv("LD_LIBRARY_PATH") ?: "").split(':').filter { it.isNotEmpty() }.forEach { d ->
            File(d).listFiles()?.forEach { found.putIfAbsent(it.name, it) }
        }
        if (ldconfig != null) runCatching {
            val arch = if (hostAbi == "x86_64") "x86-64" else "AArch64"
            ProcessBuilder(ldconfig, "-p").redirectErrorStream(true).start().inputStream.bufferedReader().readLines().forEach { line ->
                val m = Regex("""^\s+(\S+) \(([^)]*)\) => (\S+)""").find(line) ?: return@forEach
                if (arch in m.groupValues[2]) found.putIfAbsent(m.groupValues[1], File(m.groupValues[3]))
            }
        }
        listOf("/lib/x86_64-linux-gnu", "/usr/lib/x86_64-linux-gnu", "/lib/aarch64-linux-gnu", "/usr/lib/aarch64-linux-gnu", "/usr/lib64", "/lib64", "/usr/lib")
            .forEach { d -> File(d).listFiles()?.forEach { found.putIfAbsent(it.name, it) } }
        found
    }

    private fun hostFile(name: String): File? = if (name.startsWith("/")) File(name).takeIf { it.isFile } else hostLibs[name]

    /**
     * The NDK's own stubs of Android's libraries (its sysroot, newest API level): which library exports a
     * symbol, for the ones not versioned (every NDK library but bionic's). Null when no NDK is installed.
     */
    fun ndkStubs(ndk: File?): File? {
        val roots = listOfNotNull(ndk, System.getenv("ANDROID_NDK_HOME")?.let(::File)) +
            listOfNotNull(System.getenv("ANDROID_HOME"), System.getenv("ANDROID_SDK_ROOT"), System.getProperty("user.home") + "/Android/Sdk")
                .flatMap { File(it, "ndk").listFiles()?.sortedByDescending { d -> d.name }.orEmpty() }
        val triple = if (hostAbi == "x86_64") "x86_64-linux-android" else "aarch64-linux-android"
        return roots.firstNotNullOfOrNull { r ->
            File(r, "toolchains/llvm/prebuilt/linux-x86_64/sysroot/usr/lib/$triple").listFiles()
                ?.filter { it.isDirectory && it.name.toIntOrNull() != null }?.maxByOrNull { it.name.toInt() }
        }
    }

    class Here(val bionic: File, val bridge: File, val stubs: File? = null) {
        private val stubExports = HashMap<String, Set<String>>()
        /** The NDK library among [needed] that exports [symbol], per the NDK's stubs. */
        fun ndkLibraryOf(symbol: String, needed: List<String>): String? = stubs?.let { dir ->
            needed.firstOrNull { n -> stubExports.getOrPut(n) { File(dir, n).takeIf { it.isFile }?.let { Elf(n, it.readBytes()).defined } ?: emptySet() }.contains(symbol) }
        }

        /** Android library → the file answering it (null: named, but this machine has none). */
        val answers = LinkedHashMap<String, Pair<String, File?>>()
        /** Every symbol in the process's global scope → who defines it, first loaded first. */
        val global = HashMap<String, String>()
        val loaded = ArrayList<String>()

        fun label(f: File): String = when {
            f.absolutePath.startsWith(bionic.absolutePath + "/") -> "bionic_translation"
            f.absolutePath.startsWith(bridge.absolutePath + "/") -> "motu"
            else -> "host ${f.name}"
        }

        fun load(f: File) {
            val key = f.canonicalPath
            if (key in loaded) return
            loaded += key
            val elf = Elf(f.name, f.readBytes())
            val who = label(f)
            elf.defined.forEach { global.putIfAbsent(it, who) }
            elf.needed.forEach { n -> hostFile(n)?.let(::load) }
        }

        init {
            // In the process before an Android library loads: glibc, the linker (its libdl), bionic's C
            // library, and motu's NDK layer (NativeLibs.start). The rest only once a library links it.
            listOf("libc.so.6", "libm.so.6", "libdl.so.2", "libpthread.so.0").mapNotNull(::hostFile).forEach(::load)
            (AndroidLibraries.builtIn(bionic) + AndroidLibraries.map(bionic, bridge)).forEach { (android, here) -> answers[android] = here to hostFile(here) }
            listOf("libdl.so", "libc.so").forEach { answers[it]!!.second?.let(::load) }
            listOf("libmotu_native.so", "libmotu_android.so").map { File(bridge, it) }.filter { it.isFile }.forEach(::load)
        }
    }

    // ---- the verdict -------------------------------------------------------------------------------

    class Missing(val lib: String, val symbol: String, val from: String?, val func: Boolean)

    class Report(val shipped: Shipped) {
        val libraries = LinkedHashMap<String, String>()   // "<lib> → <needed>" → what answers it
        val missingLibraries = ArrayList<Pair<String, String>>() // (lib, needed)
        val resolvedBy = sortedMapOf<String, Int>()
        val missing = ArrayList<Missing>()
        val atRunTime = ArrayList<Pair<String, String>>()   // (lib, gl symbol)
        val unreadable = ArrayList<Pair<String, String>>()
        var symbols = 0
        val abiMissing get() = shipped.libs.isEmpty() && shipped.abis.isNotEmpty()
        /** Shipped for another ABI and not for this one: Android installs one ABI's folder, so loadLibrary fails. */
        val notShipped get() = if (abiMissing) emptyList() else (shipped.abis.values.flatten().toSet() - shipped.libs.keys).sorted()
        val examined get() = shipped.libs.size - unreadable.size
        val exit get() = when {
            unreadable.isNotEmpty() -> 2
            abiMissing || notShipped.isNotEmpty() || missing.isNotEmpty() || missingLibraries.isNotEmpty() -> 1
            else -> 0
        }
    }

    fun check(shipped: Shipped, here: Here): Report {
        val r = Report(shipped)
        val app = shipped.libs
        // What the app's libraries link, loaded into the global scope first: the linker loads a library's
        // DT_NEEDED before relocating it, and what one loads every later one sees.
        app.values.flatMap { it.needed }.distinct().forEach { n -> if (n !in app) here.answers[n]?.second?.let(here::load) }
        for ((name, elf) in app) {
            if (elf.unreadable != null) { r.unreadable += name to elf.unreadable!!; continue }
            for (n in elf.needed) when {
                n in app -> r.libraries["$name → $n"] = "the app's"
                n in here.answers -> here.answers[n]!!.let { (to, f) ->
                    if (f == null) r.missingLibraries += name to "$n (answered by $to, which this machine lacks)"
                    else r.libraries["$name → $n"] = here.label(f)
                }
                hostFile(n) != null -> r.libraries["$name → $n"] = "host $n"
                else -> r.missingLibraries += name to n
            }
            // The app's libraries this one links, transitively (the linker's DT_NEEDED walk).
            val linked = LinkedHashSet<String>()
            fun walk(l: Elf) { l.needed.filter { it in app && linked.add(it) }.forEach { walk(app[it]!!) } }
            walk(elf)
            for (s in elf.undefined) {
                r.symbols++
                val who = here.global["bionic_${s.name}"]
                    ?: linked.firstOrNull { s.name in app[it]!!.defined }?.let { "app" }
                    ?: here.global[s.name]
                    ?: if (s.name == "sigsetjmp") "bionic_translation" else null
                when {
                    who != null -> r.resolvedBy.merge(who, 1, Int::plus)
                    s.weak -> r.resolvedBy.merge("weak, left unset", 1, Int::plus)
                    s.name.startsWith("gl") -> r.atRunTime += name to s.name
                    else -> r.missing += Missing(name, s.name, s.from ?: here.ndkLibraryOf(s.name, elf.needed), s.func)
                }
            }
        }
        return r
    }

    // ---- output ------------------------------------------------------------------------------------

    private fun text(r: Report): String = buildString {
        val s = r.shipped
        appendLine("motu native coverage — ${s.source}")
        if (s.abis.isEmpty()) { appendLine("  – the app ships no native libraries: nothing to examine"); return@buildString }
        appendLine("  ABIs shipped: ${s.abis.entries.joinToString { (abi, l) -> "$abi (${l.size})" }} · this machine runs $hostAbi")
        if (r.abiMissing) {
            appendLine("✗ no $hostAbi build of the app's native code: ${s.abis.keys.joinToString()} only. The renderer loads a")
            appendLine("  library natively or not at all — build the app for $hostAbi too, or run the renderer on a ${s.abis.keys.first()} machine.")
            return@buildString
        }
        appendLine("  ${r.examined} libraries · ${r.symbols} symbols they link, answered by:")
        r.resolvedBy.entries.sortedByDescending { it.value }.forEach { (who, n) -> appendLine("    ${n.toString().padStart(6)}  $who") }
        if (r.atRunTime.isNotEmpty()) appendLine("    ${r.atRunTime.size.toString().padStart(6)}  the GL driver, if it has them (eglGetProcAddress, at run time): ${r.atRunTime.take(6).joinToString { it.second }}${if (r.atRunTime.size > 6) " …" else ""}")
        r.unreadable.forEach { (lib, why) -> appendLine("  ? $lib could not be read ($why): not examined") }
        if (r.notShipped.isNotEmpty()) appendLine("✗ not shipped for $hostAbi, though for ${(s.abis.keys - hostAbi).joinToString()}: ${r.notShipped.joinToString()} — Android installs one ABI's libraries, so the app's loadLibrary of these fails here")
        r.missingLibraries.forEach { (lib, n) -> appendLine("✗ $lib links $n: nothing here answers it") }
        if (r.missing.isNotEmpty()) {
            appendLine("✗ ${r.missing.size} symbols nothing here answers — the app stops when it reaches one:")
            r.missing.groupBy { it.from ?: "(no NDK installed to say which library)" }.toSortedMap().forEach { (from, ms) ->
                appendLine("    $from — ${ms.size}")
                ms.groupBy { it.lib }.forEach { (lib, l) -> appendLine("      in $lib: ${l.joinToString { it.symbol + if (it.func) "" else " (data)" }}") }
            }
        }
        val other = s.abis.keys - hostAbi
        if (other.isNotEmpty()) appendLine("  – ${other.joinToString()} not examined: this machine runs $hostAbi")
        when (r.exit) {
            0 -> appendLine("✓ every library the app ships for $hostAbi finds every library and symbol it links")
            2 -> appendLine("INCONCLUSIVE — a library could not be read; retry with a readable build")
        }
    }

    private fun json(r: Report): String {
        fun q(s: String?) = if (s == null) "null" else "\"" + s.replace("\\", "\\\\").replace("\"", "\\\"") + "\""
        val s = r.shipped
        return buildString {
            append("{\"source\":${q(s.source)},\"hostAbi\":${q(hostAbi)},\"exit\":${r.exit}")
            append(",\"abis\":{${s.abis.entries.joinToString(",") { (a, l) -> "${q(a)}:[${l.joinToString(",") { q(it) }}]" }}}")
            append(",\"examined\":${r.examined},\"symbols\":${r.symbols}")
            append(",\"resolvedBy\":{${r.resolvedBy.entries.joinToString(",") { "${q(it.key)}:${it.value}" }}}")
            append(",\"libraries\":{${r.libraries.entries.joinToString(",") { "${q(it.key)}:${q(it.value)}" }}}")
            append(",\"notShipped\":[${r.notShipped.joinToString(",") { q(it) }}]")
            append(",\"missingLibraries\":[${r.missingLibraries.joinToString(",") { "{\"lib\":${q(it.first)},\"needs\":${q(it.second)}}" }}]")
            append(",\"missing\":[${r.missing.joinToString(",") { "{\"lib\":${q(it.lib)},\"symbol\":${q(it.symbol)},\"from\":${q(it.from)},\"function\":${it.func}}" }}]")
            append(",\"atRunTime\":[${r.atRunTime.joinToString(",") { "{\"lib\":${q(it.first)},\"symbol\":${q(it.second)}}" }}]")
            append(",\"unreadable\":[${r.unreadable.joinToString(",") { "{\"lib\":${q(it.first)},\"why\":${q(it.second)}}" }}]}")
        }
    }

    @JvmStatic fun main(args: Array<String>) {
        var bionic = System.getProperty("motu.bionic")?.takeIf { it.isNotEmpty() } ?: System.getenv("MOTU_BIONIC")
        var bridge = System.getProperty("motu.nativeBridge")?.takeIf { it.isNotEmpty() }
        var asJson = false
        var ndk: File? = null
        val paths = ArrayList<File>()
        val it = args.iterator()
        while (it.hasNext()) when (val a = it.next()) {
            "--bionic" -> bionic = it.next()
            "--bridge" -> bridge = it.next()
            "--json" -> asJson = true
            "--ndk" -> ndk = File(it.next())
            else -> paths += File(a)
        }
        fun cannot(why: String): Nothing { System.err.println("motu native coverage: INCONCLUSIVE — $why"); exitProcess(2) }
        if (paths.isEmpty()) cannot("name an APK, an AAB, a folder of libraries or a .so")
        val b = bionic?.let(::File)?.takeIf { File(it, "libdl_bio.so.0").isFile }
            ?: cannot("no bionic_translation build (--bionic <its build folder>, or build one: sh motu/android/native/bionic.sh): what answers bionic's C library is unknown")
        val n = bridge?.let(::File)?.takeIf { File(it, "libmotu_android.so").isFile }
            ?: cannot("motu's NDK layer is not built (--bridge <build/motu/native>, motu.gradle's motuNative_* tasks)")
        val reports = paths.map { p ->
            val shipped = runCatching { shipped(p) }.getOrElse { e -> cannot("${p.path}: ${e.message}") }
            check(shipped, Here(b, n, ndkStubs(ndk))) // one process per app: nothing one app loads answers another's
        }
        if (asJson) println(if (reports.size == 1) json(reports[0]) else reports.joinToString(",", "[", "]") { json(it) })
        else reports.forEach { print(text(it)) }
        exitProcess(reports.maxOf { it.exit })
    }
}
