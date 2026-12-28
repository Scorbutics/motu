package dev.motu.android

import android.content.ComponentName
import androidx.test.core.app.ApplicationProvider
import org.robolectric.shadows.ShadowProcess

/**
 * The app's processes, as a device runs them: an Activity whose manifest names another process (`android:process`) runs
 * in that one, started when it is first needed, and `Process.killProcess` ends it; its Activities go with it.
 *
 * One JVM runs them all here, so what a process has of its own is its native state, its pid and its name. Each process
 * other than the app's main one is a namespace of the browser's runtime (sowasm's: the app's native libraries in it are
 * fresh copies, their constructors and JNI_OnLoad run again, their signal handlers their own; a process that ends is a
 * namespace that ends, its threads stopped). An app that keeps per-process state in Java statics still sees one set of
 * them: they are shared, unlike on a device. Without that runtime (a desktop JVM: [builtin] false), every process is the
 * main one, as before.
 *
 * The main thread runs the code of the Activity in front, in its process ([front]); the lifecycle of one below runs in
 * its own ([inside]).
 */
object Processes {
    /** Set by a JVM whose runtime has namespaces (WjASM's libandroid extension binds the methods below). */
    @JvmField @Volatile var builtin = false

    @JvmStatic external fun create(): Int
    @JvmStatic external fun enter(ns: Int): Int
    @JvmStatic external fun setDefault(ns: Int)
    @JvmStatic external fun end(ns: Int)

    private class Running(val name: String, val ns: Int, val pid: Int)

    private val context get() = ApplicationProvider.getApplicationContext<android.app.Application>()
    private val running = HashMap<String, Running>()
    private val mainPid by lazy { android.os.Process.myPid() }
    private var lastPid = 0

    /** The app's main process: its package's name, or the one its manifest gives the application. */
    val main: String get() = context.applicationInfo.processName ?: context.packageName

    /** The process an Activity of the app runs in. */
    fun of(component: ComponentName): String =
        runCatching { context.packageManager.getActivityInfo(component, 0).processName }.getOrNull() ?: main

    private fun started(name: String): Running {
        running[name]?.let { return it }
        val main = mainPid
        if (name == this.main) return Running(name, 0, main).also { running[name] = it }
        lastPid = maxOf(lastPid, main) + 1
        val p = Running(name, if (builtin) create() else 0, lastPid)
        running[name] = p
        note("process $name started (pid ${p.pid})" +
            if (builtin) ": its native libraries are copies of their own (namespace ${p.ns})" else ": its native state is the main process's")
        return p
    }

    private fun become(p: Running) {
        ShadowProcess.setPid(p.pid)
        ShadowProcess.setProcessName(p.name)
    }

    /** The Activity in front runs in [name], started if it is not running: what the main thread runs is that process's. */
    fun front(name: String) {
        val p = started(name)
        if (builtin) setDefault(p.ns)
        become(p)
    }

    /** Runs [block] on this thread in the process [name] (an Activity's lifecycle that is not the one in front). */
    fun <T> inside(name: String, block: () -> T): T {
        val p = started(name)
        val was = if (builtin) enter(p.ns) else -1
        val pid = android.os.Process.myPid()
        val pname = runCatching { android.app.Application.getProcessName() }.getOrNull()
        become(p)
        try {
            return block()
        } finally {
            if (builtin) enter(was)
            ShadowProcess.setPid(pid)
            if (pname != null) ShadowProcess.setProcessName(pname)
        }
    }

    /**
     * The processes that `Process.killProcess` ended since the last call, other than the main one (whose end is the app's
     * own, as before): each one's namespace ends, and a later start of one of its Activities starts it afresh.
     */
    fun killed(): List<String> {
        val gone = running.values.filter { it.name != main && ShadowProcess.wasKilled(it.pid) }
        if (gone.isEmpty()) return emptyList()
        for (p in gone) {
            running.remove(p.name)
            if (builtin && p.ns != 0) end(p.ns)
            note("process ${p.name} (pid ${p.pid}) ended: killProcess")
        }
        ShadowProcess.clearKilledProcesses()
        return gone.map { it.name }
    }

    private fun note(line: String) = println("motu renderer: $line")
}
