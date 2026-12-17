package dev.motu.android

import android.database.sqlite.SQLiteDatabase
import java.io.File
import java.io.IOException
import java.net.Proxy
import java.net.ProxySelector
import java.net.SocketAddress
import java.net.URI
import org.json.JSONArray
import org.json.JSONObject
import org.robolectric.RuntimeEnvironment
import org.robolectric.shadows.ShadowLog

/**
 * WHAT THE APP DID while a request was answered, beyond its frame: the WITNESSES a settled answer
 * carries (`witness`), so a page, a recording and a person reading either can see them. Everything is
 * read where the platform puts it, never from the app's own code:
 *
 * - `logs`: what the app wrote with `android.util.Log` (Robolectric keeps every line);
 * - `files`: what changed under the app's data folder (`dataDir`: its files, preferences, databases),
 *   with the text of a small text file as it is now (a preferences XML, a JSON store);
 * - `db`: for each SQLite file that changed, the rows of each table it holds, before and after;
 * - `network`: every address the app's connections asked a proxy for (`ProxySelector`, which
 *   `HttpURLConnection`, OkHttp and most clients consult before they connect).
 *
 * "While a request was answered" is "since the last answer": what the app did in between (a write on a
 * background thread) is the next answer's. Off with -Pmotu.witness=false.
 */
object Witnesses {
    private val enabled = System.getProperty("motu.witness") != "false"
    private const val MAX_LINES = 60
    private const val MAX_TEXT = 4096

    private var logsSeen = 0
    private var files: Map<String, Pair<Long, Long>> = emptyMap() // path -> (size, modified)
    private val tables = HashMap<String, Map<String, Long>>() // db path -> table -> rows
    private val asked = ArrayList<String>()
    private var installed = false

    /** Once the app runs: the baseline, and the proxy hook. */
    fun start() {
        if (!enabled || installed) return
        installed = true
        logsSeen = ShadowLog.getLogs().size
        files = scan()
        for (path in files.keys) if (isDb(path)) tables[path] = rowsOf(path) ?: continue
        val inner = ProxySelector.getDefault()
        ProxySelector.setDefault(object : ProxySelector() {
            override fun select(uri: URI): List<Proxy> {
                synchronized(asked) { if (asked.size < MAX_LINES) asked += uri.toString() }
                return inner?.select(uri) ?: listOf(Proxy.NO_PROXY)
            }
            override fun connectFailed(uri: URI, sa: SocketAddress, ioe: IOException) { inner?.connectFailed(uri, sa, ioe) }
        })
    }

    /** What happened since the last call, or null when nothing did. */
    fun since(): JSONObject? {
        if (!enabled || !installed) return null
        val out = JSONObject()
        val logs = ShadowLog.getLogs()
        if (logs.size > logsSeen) {
            // The renderer's own harness (androidx.test, which starts the app's Activities) is not the app.
            val fresh = logs.subList(logsSeen, logs.size).filter { it.tag !in HARNESS }
            out.put("logs", JSONArray().also { a ->
                fresh.take(MAX_LINES).forEach { l ->
                    a.put(JSONObject().put("level", LEVELS.getOrElse(l.type) { "?" }).put("tag", l.tag ?: "").put("text", (l.msg ?: "") + (l.throwable?.let { " — $it" } ?: "")))
                }
            })
            if (fresh.size > MAX_LINES) out.put("logsMore", fresh.size - MAX_LINES)
            if (fresh.isEmpty()) out.remove("logs")
            logsSeen = logs.size
        }
        val now = scan()
        val root = dataDir()
        val changed = JSONArray()
        val dbs = JSONArray()
        for ((path, stat) in now) {
            val was = files[path]
            if (was == stat) continue
            val f = File(path)
            val o = JSONObject().put("path", root?.let { f.relativeTo(it).path } ?: path).put("change", if (was == null) "created" else "changed").put("bytes", stat.first)
            if (stat.first <= MAX_TEXT && TEXT.containsMatchIn(f.name)) runCatching { f.readText() }.getOrNull()?.let { o.put("text", it) }
            changed.put(o)
        }
        for (path in files.keys - now.keys) changed.put(JSONObject().put("path", root?.let { File(path).relativeTo(it).path } ?: path).put("change", "removed"))
        // A database is read again when it, or its journal, changed.
        for (db in (now.keys + files.keys).filter(::isDb).toSet()) {
            val touched = listOf(db, "$db-wal", "$db-journal").any { now[it] != files[it] }
            if (!touched) continue
            val rows = if (db in now) rowsOf(db) ?: continue else emptyMap()
            val before = tables[db] ?: emptyMap()
            for (t in (rows.keys + before.keys).sorted()) {
                if (rows[t] == before[t]) continue
                dbs.put(JSONObject().put("file", File(db).name).put("table", t).put("rows", rows[t] ?: JSONObject.NULL).put("was", before[t] ?: JSONObject.NULL))
            }
            tables[db] = rows
        }
        files = now
        if (changed.length() > 0) out.put("files", changed)
        if (dbs.length() > 0) out.put("db", dbs)
        val urls = synchronized(asked) { asked.toList().also { asked.clear() } }
        if (urls.isNotEmpty()) out.put("network", JSONArray().also { a -> urls.forEach { a.put(JSONObject().put("url", it)) } })
        return out.takeIf { it.length() > 0 }
    }

    private val HARNESS = setOf("LifecycleMonitor", "ActivityScenario", "ActivityLifecycleMonitor", "MonitoringInstr", "TestRunner")
    private val LEVELS = mapOf(2 to "V", 3 to "D", 4 to "I", 5 to "W", 6 to "E", 7 to "A")
    private val TEXT = Regex("\\.(xml|json|txt|properties|csv)$")

    private fun dataDir(): File? = runCatching { RuntimeEnvironment.getApplication().dataDir }.getOrNull()

    private fun isDb(path: String) = !path.endsWith("-wal") && !path.endsWith("-journal") && !path.endsWith("-shm") &&
        (path.contains("/databases/") || path.endsWith(".db") || path.endsWith(".sqlite"))

    private fun scan(): Map<String, Pair<Long, Long>> {
        val root = dataDir() ?: return emptyMap()
        return root.walkTopDown().onEnter { it.name != "code_cache" }.filter { it.isFile }
            .associate { it.path to (it.length() to it.lastModified()) }
    }

    private fun rowsOf(path: String): Map<String, Long>? = runCatching {
        SQLiteDatabase.openDatabase(path, null, SQLiteDatabase.OPEN_READONLY).use { db ->
            val names = db.rawQuery("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%' AND name != 'android_metadata'", null).use { c ->
                generateSequence { if (c.moveToNext()) c.getString(0) else null }.toList()
            }
            names.associateWith { t -> db.rawQuery("SELECT count(*) FROM \"${t.replace("\"", "\"\"")}\"", null).use { c -> if (c.moveToFirst()) c.getLong(0) else 0L } }
        }
    }.getOrNull()
}
