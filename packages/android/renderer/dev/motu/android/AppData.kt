package dev.motu.android

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject
import java.io.File
import java.nio.file.Files
import java.nio.file.StandardCopyOption

/**
 * The app's DATA as a starting state: a SNAPSHOT is a copy of its data folder (files, databases,
 * preferences) taken from a renderer that ran it, and a renderer started with one begins from it — the
 * app as installed with that data, before its first screen.
 *
 * Restored only when a renderer STARTS (`-Dmotu.snapshot=<name>`, set by a renderer hub from the page's
 * `?snapshot=<name>`): data put back under a running app would point whatever it keeps in its process (a
 * database singleton, a native VM) at files that changed beneath it. A renderer hub runs one renderer
 * per app and snapshot, so each starting state is a process of its own.
 *
 * Snapshots live under `motu.snapshots` (MOTU_SNAPSHOTS; the hub's ~/.cache/motu/snapshots), as
 * `<root>/<package>/<name>/` — the data folder's own layout, so one can be read with a file browser.
 *
 * WHERE THE DATA WAS. An app may keep absolute paths to its own files (PSDK stores its projects' paths in
 * its database, and lists only those under its files folder). On a device that path never moves
 * (/data/user/0/<package>), and neither does a renderer's ([placeDeclared], renderer-jvm.sh). Where
 * renderers cannot have that one path, each has a temporary folder of its own: a snapshot records every
 * data-folder path its data was written under ([META]: `origins`) and a restore links each to this
 * renderer's folder, so the FILES are found — and says so, since a path the app compares as text is not.
 */
object AppData {
    private val NAME = Regex("^[a-z0-9][a-z0-9._-]{0,63}$")
    /** What a snapshot leaves out: what Android itself may clear at any time. */
    private val SKIP = setOf("cache", "code_cache", "no_backup")
    /** The snapshot's own record, beside the data: { package, origins, saved }. */
    private const val META = ".motu-snapshot.json"
    /** The app's Activities when it was taken, with their saved state ([AppMode.savedActivities]). */
    private const val ACTIVITIES = ".motu-activities.json"

    /**
     * The Activities the restored snapshot kept. Every launch that names none starts them again (each page
     * that opens this state, and Relaunch), so the state stays one address: the app on that screen.
     */
    var activities: JSONArray? = null
        private set

    /** The data-folder paths the restored data was written under (empty: none restored). */
    private var origins: List<String> = emptyList()

    /** The snapshot this renderer started from, or null. */
    var restored: String? = null
        private set

    private fun root(): File? = System.getProperty("motu.snapshots")?.ifBlank { null }?.let(::File)

    /**
     * Moves the app's data folder to `<motu.dataDir>/<package>` — the one path every renderer of this
     * machine sees as its own (renderer-jvm.sh mounts a private folder there) — as on a phone, where it
     * never moves. Before the app's first screen, so every path it asks for from then on is there. What
     * the app wrote before (its Application's onCreate) moves with it, and the old folder becomes a link
     * to the new one, for what it kept the path of. Without `motu.dataDir`: Robolectric's own folder.
     */
    fun placeDeclared(app: android.app.Application) {
        val root = System.getProperty("motu.dataDir")?.ifBlank { null } ?: return
        val dir = File(root, app.packageName)
        val old = app.dataDir
        if (old.absoluteFile == dir.absoluteFile) return
        dir.mkdirs()
        for (child in old.listFiles().orEmpty()) copyTree(child, File(dir, child.name))
        val info = app.applicationInfo
        info.dataDir = dir.path
        setField(info, "credentialProtectedDataDir", dir.path)
        setField(info, "deviceProtectedDataDir", dir.path)
        val base = (app as android.content.ContextWrapper).baseContext
        getField(base, "mPackageInfo")?.let { apk ->
            (getField(apk, "mApplicationInfo") as? android.content.pm.ApplicationInfo)?.let {
                it.dataDir = dir.path
                setField(it, "credentialProtectedDataDir", dir.path)
                setField(it, "deviceProtectedDataDir", dir.path)
            }
            setField(apk, "mDataDir", dir.path)
            for (f in listOf("mDataDirFile", "mCredentialProtectedDataDirFile", "mDeviceProtectedDataDirFile")) setField(apk, f, dir)
        }
        // What the context already worked out from the old folder.
        for (f in listOf("mFilesDir", "mDatabasesDir", "mPreferencesDir", "mNoBackupFilesDir", "mCacheDir", "mCodeCacheDir", "mCratesDir", "mSharedPrefsPaths")) setField(base, f, null)
        try {
            old.deleteRecursively()
            Files.createSymbolicLink(old.toPath(), dir.toPath())
        } catch (e: Exception) {
            System.err.println("motu: the app's first data folder ${old} stays (${e.message}); what it wrote there was copied to ${dir}")
        }
        if (app.dataDir.absoluteFile != dir.absoluteFile || app.filesDir.parentFile?.absoluteFile != dir.absoluteFile)
            System.err.println("motu: the app's data folder did not move to $dir (it reports ${app.dataDir}, files in ${app.filesDir})")
    }

    private fun fieldOf(o: Any, name: String): java.lang.reflect.Field? {
        var c: Class<*>? = o.javaClass
        while (c != null) {
            try { return c.getDeclaredField(name).also { it.isAccessible = true } } catch (_: NoSuchFieldException) {}
            c = c.superclass
        }
        return null
    }
    private fun getField(o: Any, name: String): Any? = fieldOf(o, name)?.get(o)
    private fun setField(o: Any, name: String, value: Any?) { fieldOf(o, name)?.set(o, value) }

    /** Puts the declared snapshot (`motu.snapshot`) in the app's data folder. Throws when it is not there. */
    fun restoreDeclared(context: Context) {
        val name = System.getProperty("motu.snapshot")?.ifBlank { null } ?: return
        val dir = dirOf(context, name)
        if (!dir.isDirectory) {
            val has = dir.parentFile?.list()?.sorted().orEmpty()
            throw IllegalStateException("no snapshot \"$name\" for ${context.packageName} in ${dir.parentFile} (has: ${has.joinToString().ifEmpty { "none" }})")
        }
        val started = System.nanoTime()
        var n = 0
        for (child in dir.listFiles().orEmpty()) if (child.name != META && child.name != ACTIVITIES) n += copyTree(child, File(context.dataDir, child.name))
        activities = File(dir, ACTIVITIES).takeIf { it.isFile }?.let { JSONArray(it.readText()) }
        restored = name
        origins = File(dir, META).takeIf { it.isFile }?.let { meta ->
            JSONObject(meta.readText()).optJSONArray("origins")?.let { a -> List(a.length()) { a.getString(it) } }
        }.orEmpty()
        val here = context.dataDir.toPath().toAbsolutePath()
        for (origin in origins) {
            val at = File(origin).toPath()
            if (at == here) continue
            try {
                if (Files.isSymbolicLink(at)) Files.delete(at)
                if (Files.exists(at)) {
                    System.err.println("motu: snapshot \"$name\": $origin is a real folder (its renderer still runs?), not linked: paths the app kept there lead to that one")
                    continue
                }
                Files.createDirectories(at.parent)
                Files.createSymbolicLink(at, here)
            } catch (e: Exception) {
                System.err.println("motu: snapshot \"$name\": could not link $origin to this data folder: ${e.message}")
            }
        }
        val moved = origins.filter { File(it).toPath() != here }
        val screens = activities?.let { a -> List(a.length()) { a.getJSONObject(it).optString("activity") } }.orEmpty()
        val took = (System.nanoTime() - started) / 1_000_000
        println("MOTU_RENDERER_STEP snapshot Restored snapshot \"$name\": $n files in ${if (took < 1000) "$took ms" else "%.1f s".format(took / 1000.0)}"
            + (if (screens.isEmpty()) "" else ", opens on ${screens.joinToString(" > ") { it.substringAfterLast('.') }}"))
        println("motu: started from snapshot \"$name\" ($n file(s), ${(System.nanoTime() - started) / 1_000_000} ms${if (screens.isEmpty()) "" else ", the app opens on ${screens.joinToString(" > ")} as it was left"}${if (moved.isEmpty()) "" else ", taken in another data folder: ${moved.size} linked here, paths the app stored may not match"})")
    }

    /**
     * Copies the app's data folder, as it is now, into the snapshot [name]; replaces one of that name. With
     * [screens] (the running app's Activities and their saved state), a renderer started from it opens the
     * app on that screen, as a phone brings back an app whose process it ended in the background.
     */
    fun save(context: Context, name: String, screens: JSONArray? = null): JSONObject {
        if (!NAME.matches(name)) throw Contradicted("a snapshot name is lower-case letters, digits, '.', '-' or '_' (got \"$name\")")
        val dir = dirOf(context, name)
        dir.parentFile.mkdirs()
        val staging = File(dir.parentFile, ".$name.saving")
        staging.deleteRecursively()
        var files = 0
        var bytes = 0L
        for (child in context.dataDir.listFiles().orEmpty()) {
            if (child.name in SKIP) continue
            files += copyTree(child, File(staging, child.name))
        }
        staging.walkTopDown().filter { it.isFile }.forEach { bytes += it.length() }
        // Where this data was written: the earlier folders it came from, and this one.
        val all = (origins + context.dataDir.toPath().toAbsolutePath().toString()).distinct()
        if (screens != null && screens.length() > 0) File(staging, ACTIVITIES).writeText(screens.toString())
        val names = (0 until (screens?.length() ?: 0)).map { screens!!.getJSONObject(it).optString("activity") }
        File(staging, META).writeText(JSONObject().put("package", context.packageName)
            .put("origins", org.json.JSONArray(all)).put("saved", java.time.Instant.now().toString())
            .put("fingerprint", fingerprint(context, staging, names)).toString(2))
        val old = File(dir.parentFile, ".$name.old")
        old.deleteRecursively()
        if (dir.exists()) Files.move(dir.toPath(), old.toPath(), StandardCopyOption.ATOMIC_MOVE)
        Files.move(staging.toPath(), dir.toPath(), StandardCopyOption.ATOMIC_MOVE)
        old.deleteRecursively()
        return JSONObject().put("name", name).put("path", dir.path).put("files", files).put("bytes", bytes)
            .put("activities", JSONArray((0 until (screens?.length() ?: 0)).map { screens!!.getJSONObject(it).optString("activity") }))
    }

    /**
     * What this data IS, without its bytes: the files it holds (their paths), each database's schema
     * version, tables and row counts, the Activities it opens on, and the app version that wrote it. Two
     * runs that reach the same state agree on it even when timestamps and ids differ; a recipe that no
     * longer reaches what a snapshot holds (a migration, a changed import, another screen) does not.
     * Stored with every snapshot ([META] `fingerprint`), and read from a running app (NRP `fingerprint`).
     */
    fun fingerprint(context: Context, dir: File = context.dataDir, activities: List<String> = emptyList()): JSONObject {
        val files = ArrayList<String>()
        val databases = JSONObject()
        val companion = Regex("-(journal|wal|shm)$")
        dir.walkTopDown().onEnter { it == dir || it.relativeTo(dir).path.substringBefore('/') !in SKIP }.filter { it.isFile }.forEach { f ->
            val rel = f.relativeTo(dir).path
            if (rel == META || rel == ACTIVITIES || companion.containsMatchIn(rel)) return@forEach
            if (rel.startsWith("databases/")) databases.put(rel.removePrefix("databases/"), database(f)) else files += rel
        }
        val info = runCatching { context.packageManager.getPackageInfo(context.packageName, 0) }.getOrNull()
        return JSONObject()
            .put("app", JSONObject().put("version", info?.versionName ?: JSONObject.NULL).put("code", info?.longVersionCode ?: JSONObject.NULL))
            .put("files", JSONArray(files.sorted()))
            .put("databases", databases)
            .put("activities", JSONArray(activities))
    }

    /** A database's schema version, and each table with its row count — read from a copy, never in place. */
    private fun database(file: File): JSONObject {
        val tmp = Files.createTempDirectory("motu-db").toFile()
        return try {
            val copy = File(tmp, file.name)
            for (part in listOf("", "-wal", "-shm", "-journal")) File(file.path + part).takeIf { it.exists() }?.copyTo(File(copy.path + part))
            val db = android.database.sqlite.SQLiteDatabase.openDatabase(copy.path, null, android.database.sqlite.SQLiteDatabase.OPEN_READWRITE)
            try {
                val tables = JSONObject()
                db.rawQuery("SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name", null).use { c ->
                    while (c.moveToNext()) {
                        val t = c.getString(0)
                        db.rawQuery("SELECT COUNT(*) FROM \"${t.replace("\"", "\"\"")}\"", null).use { n -> if (n.moveToFirst()) tables.put(t, n.getLong(0)) }
                    }
                }
                JSONObject().put("version", db.version).put("tables", tables)
            } finally { db.close() }
        } catch (e: Exception) {
            JSONObject().put("unreadable", "${e.javaClass.simpleName}: ${e.message}")
        } finally { tmp.deleteRecursively() }
    }

    private fun dirOf(context: Context, name: String): File {
        val root = root() ?: throw Contradicted("this renderer has no snapshot folder (motu.snapshots / MOTU_SNAPSHOTS)")
        return File(File(root, context.packageName), name)
    }

    /** Copies [from] (a file or a folder) to [to]; returns the files copied. */
    private fun copyTree(from: File, to: File): Int {
        if (from.isFile) {
            to.parentFile.mkdirs()
            Files.copy(from.toPath(), to.toPath(), StandardCopyOption.REPLACE_EXISTING)
            return 1
        }
        var n = 0
        for (child in from.listFiles().orEmpty()) n += copyTree(child, File(to, child.name))
        if (n == 0) to.mkdirs()
        return n
    }
}
