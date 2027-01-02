package dev.motu.android

import android.app.Activity
import android.content.Intent
import android.os.Looper
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
import androidx.compose.runtime.tooling.CompositionData
import androidx.compose.runtime.tooling.CompositionGroup
import androidx.compose.runtime.tooling.parseSourceInformation
import androidx.compose.ui.platform.ViewRootForTest
import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.test.core.app.ApplicationProvider
import org.json.JSONArray
import org.json.JSONObject
import org.robolectric.Robolectric
import org.robolectric.Shadows.shadowOf
import org.robolectric.android.controller.ActivityController
import org.robolectric.shadows.ShadowToast

/**
 * NRP `app`: the APP itself, its real Activities in the sandbox — not islands, not a model of it.
 *
 * Navigation is the app's: what it starts (`startActivity`, `startActivityForResult`, an Activity
 * Result launcher) is read back from the sandbox's instrumentation and, when it resolves to one of the
 * app's own Activities, that Activity is created with the very Intent the app built; when one finishes
 * (Save calling `setResult` + `finish`, or Back), its result goes back to the Activity that asked, the
 * way the system delivers it. Nothing here declares a screen, a route or a result: an Intent that leaves
 * the app (the share sheet) and a Toast are REPORTED, as what a device would show over the app.
 *
 * Actions: `launch {activity?, fresh?}` (the manifest's LAUNCHER by default), `tap {node | text}` (a
 * real touch at the node's centre), `pointer {phase, x, y}` (a finger on the top window, see [Finger]),
 * `back` (the system's Back), `state`. Every reply is the stack, the top Activity's semantics, and what
 * happened since the last reply — except a pointer's down and moves, which are live: the ticks show them.
 */
class AppMode(private val settle: () -> Unit, private val afterInput: () -> Unit, private val finger: Finger,
              private val keyboard: Keyboard) {
    /** An Activity running, in its [process] (see [Processes]). */
    private class Entry(val controller: ActivityController<out Activity>, val intent: Intent, val requestCode: Int?,
                        val process: String) {
        val activity: Activity get() = controller.get()
    }

    private val stack = ArrayList<Entry>()

    /** The Activities running, bottom to top (their class names as the app declares them). */
    fun activityNames(): List<String> = stack.map { it.activity.localClassName }

    /**
     * The composables a page asks to be told about (`observe`: `pkg.FileKt.Function` targets — a region's
     * root, its islands): each reply says which the top Activity composed, with the arguments the APP
     * passed them (`composed`). Read from Compose's own record of the composition — what Layout
     * Inspector reads — so which Activity shows which region is the app's, never declared.
     */
    private var observing: List<String> = emptyList()

    init {
        // Compositions keep their slot tables for inspection only when this is on, from their creation.
        androidx.compose.ui.platform.isDebugInspectorInfoEnabled = true
    }
    private val events = JSONArray()
    private var toasts = 0
    /** The phone around the app: its knobs, what it saw the app do, and what the system shows over it. */
    private val device = Device { events.put(it) }
    /** Where the top Activity is in its lifecycle while the system shows something over it. */
    private enum class Life { RESUMED, PAUSED, STOPPED }
    private var life = Life.RESUMED
    /** The last [news] the page was told: a request or another app it has not seen yet is news. */
    private var told: Pair<Int?, Any?> = null to null
    /** When a finger was lifted whose outcome the page has not been told (the app's clock), or null. */
    private var owedSince: Long? = null
    /** An app that never stops animating is told of all the same, this long after the lift. */
    private val OWED_AT_MOST_MS = 3_000L
    /** The first finger down of the last gesture, and until when its press shows before the screen it opens (the app's clock). */
    private var pressedAt = 0L
    private var pressShownUntil = 0L
    /** No frame has gone out since the finger was lifted: what the lift moved has yet to be drawn. */
    private var liftUnseen = false
    /** A press is seen this long before the screen it opens replaces it: what a phone takes to bring one up. */
    private val PRESS_SHOWN_MS = 200L
    private val context get() = ApplicationProvider.getApplicationContext<android.app.Application>()

    /** The window the device shows: the top Activity's, or null when the app is not running. */
    val window: View? get() = stack.lastOrNull()?.activity?.window?.decorView

    fun handle(seq: Int, m: JSONObject): JSONObject {
        m.optJSONArray("observe")?.let { a -> observing = (0 until a.length()).map { a.getString(it) } }
        when (val action = m.optString("action")) {
            "launch" -> launch(m)
            "tap" -> tap(m)
            "pointer" -> {
                val held = finger.held
                // A tap that comes while the last one's press still shows is for the screen that one opens: on the
                // old one, it would open it twice.
                if (!held && opening) follow(settleFirst = false, live = true)
                val phase = finger.apply(window ?: throw Contradicted("the app is not running: send app launch first"), m)
                afterInput()
                if (!held) pressedAt = android.os.SystemClock.uptimeMillis()
                if (phase != "up") {
                    return JSONObject().put("type", "settled").put("seq", seq).put("slot", "app").put("live", true).put("phase", phase)
                }
                // What the finger did is the app's: a click may start or finish an Activity. Only then is
                // there something to settle — a scroll's fling keeps going in the ticks.
                val before = stack.lastOrNull()
                // The screen a click opens waits for the press to be seen (see [followIfPending]). A press held
                // past the tap timeout, when a list's row lights up, has been seen for that long already.
                val now = android.os.SystemClock.uptimeMillis()
                val seen = maxOf(0, now - pressedAt - android.view.ViewConfiguration.getTapTimeout())
                pressShownUntil = now + maxOf(0, PRESS_SHOWN_MS - seen)
                liftUnseen = true
                runDue()
                syncFocus()
                if (!pressShowing(moving = false)) follow(settleFirst = false, live = true)
                // The whole state (the semantics, the composition's walk) is read once the app comes to
                // rest, by [news]: read here, it held the first frames of every fling, on any app. What
                // the lift already did — a screen opened, a toast, a request — is told at once.
                if (stack.lastOrNull() !== before || hasNews()) return reply(seq)
                owedSince = android.os.SystemClock.uptimeMillis()
                return JSONObject().put("type", "settled").put("seq", seq).put("slot", "app").put("live", true).put("phase", phase)
            }
            "key", "text" -> {
                // The page's keyboard on the top window (see Keyboard): live, the ticks show it.
                val view = window ?: throw Contradicted("the app is not running: send app launch first")
                keyboard.catchUp()
                // Keys go to the focused window: a dialog's field takes them over the Activity's.
                val focused = Windows.focused(view)
                if (action == "key") keyboard.key(focused, m) else keyboard.text(focused, m)
                return JSONObject().put("type", "settled").put("seq", seq).put("slot", "app").put("live", true)
            }
            "back" -> back()
            "upload" -> {
                // A piece of a picked file, ahead of the answer that names it: nothing on screen changes.
                device.upload(m)
                return JSONObject().put("type", "settled").put("seq", seq).put("slot", "app")
            }
            "state" -> {}
            "answer" -> answer(m)
            "device" -> {
                device.install()
                m.optJSONObject("set")?.let { device.set(it) }
                m.optString("notification").ifEmpty { null }?.let { device.tapNotification(it) }
            }
            else -> throw Contradicted("app action '$action': one of launch, tap, pointer, key, text, back, answer, upload, device, state (the display: NRP display)")
        }
        follow(lenient = m.optBoolean("lenient"))
        return reply(seq)
    }

    /** Runs the main looper's tasks due within [budgetMs] of now, moving the clock to each in turn. */
    private fun runSoon(budgetMs: Long = 500) {
        val looper = shadowOf(Looper.getMainLooper())
        var left = budgetMs
        while (left > 0) {
            val wait = looper.nextScheduledTaskTime.toMillis() - android.os.SystemClock.uptimeMillis()
            if (looper.nextScheduledTaskTime.isZero || wait > left) return
            looper.idleFor(java.time.Duration.ofMillis(maxOf(wait, 0)))
            left -= maxOf(wait, 1)
        }
    }

    /**
     * What is due NOW on the main looper, and no more. Unpaused, Robolectric's Choreographer moves the clock
     * by itself for each frame asked for: a row's ripple, animating, ran to its end in here, and the click its
     * list delivers 64 ms after the lift with it — the next screen was up before the press had one frame.
     */
    private fun runDue() {
        org.robolectric.shadows.ShadowChoreographer.setPaused(true)
        try { shadowOf(Looper.getMainLooper()).idle() } finally { org.robolectric.shadows.ShadowChoreographer.setPaused(false) }
    }

    /** The app has started a screen, or finished the one in front, and it is not followed yet. */
    val opening: Boolean get() = stack.lastOrNull()?.let {
        covered() == null && (it.activity.isFinishing || shadowOf(it.activity).peekNextStartedActivity() != null)
    } ?: false

    /**
     * The screen in front still shows the press that opens the next one. On a phone the app comes up beside it,
     * drawn by a thread of its own; here one thread does both, and once the next screen is being made nothing is
     * drawn until it is there. So the press plays first, while something moves, for the time a phone would take.
     */
    private fun pressShowing(moving: Boolean) =
        opening && (moving || liftUnseen) && android.os.SystemClock.uptimeMillis() < pressShownUntil

    /**
     * LIVE: after a tick, follow a navigation the app made in it — a click the ticks' time delivered
     * started an Activity, or one finished — so the next frame is the new screen, as on a device.
     */
    fun followIfPending(moving: Boolean): Boolean {
        reap()
        val entry = stack.lastOrNull() ?: return false
        syncFocus() // a dialog or popup the ticks' time opened takes the focus
        if (covered() == null) device.observe(entry.activity)?.let { show(it, entry); return true }
        if (!opening) return false
        if (pressShowing(moving)) { liftUnseen = false; return false }
        follow(settleFirst = false, live = true)
        return true
    }

    private fun launch(m: JSONObject) {
        val named = m.optString("state").ifEmpty { null }
        val start = named?.let { name ->
            val states = (context as? MotuStates)?.motuStates.orEmpty()
            states[name] ?: throw Contradicted("no starting state '$name': " + if (states.isEmpty()) "the app's test Application has none (MotuStates)" else "it has ${states.keys.sorted().joinToString()}")
        }
        device.install()
        while (stack.isNotEmpty()) stack.removeAt(stack.size - 1).let { e -> Processes.inside(e.process) { e.controller.pause().stop().destroy() } }
        device.pending = null
        device.outside = null
        device.returning = null
        life = Life.RESUMED
        keyboard.hide(null)
        if (m.optBoolean("fresh", false)) {
            device.freshInstall()
            // A first launch: the app's stored data gone, as after a fresh install.
            java.io.File(context.dataDir, "shared_prefs").listFiles()?.forEach { context.deleteSharedPreferences(it.name.removeSuffix(".xml")) }
            // Its databases too. An uninstall ends the process, and with it any open connection an app keeps
            // in a static (an old app's `SQLiteOpenHelper` singleton); here the process lives on, so the open
            // connections are closed first — the helper reopens on its next call and finds the file gone. Seen
            // against a phone: a fresh launch still listed the report submitted in the previous walk.
            runCatching {
                @Suppress("UNCHECKED_CAST")
                (android.database.sqlite.SQLiteDatabase::class.java.getDeclaredMethod("getActiveDatabases")
                    .apply { isAccessible = true }.invoke(null) as List<android.database.sqlite.SQLiteDatabase>)
                    .forEach { db -> runCatching { db.close() } }
            }
            forgetGraph()
            context.databaseList().filter { !it.endsWith("-journal") && !it.endsWith("-wal") && !it.endsWith("-shm") }
                .forEach { context.deleteDatabase(it) }
            listOf(context.filesDir, context.cacheDir).forEach { dir -> dir.listFiles()?.forEach { it.deleteRecursively() } }
        }
        // The Activities a snapshot kept (AppData), on a launch that names none: the app comes back where it
        // was left, as after the system ended its process in the background.
        val kept = if (start != null || m.optBoolean("fresh", false) || m.optString("activity").isNotEmpty()) null else AppData.activities
        if (kept != null && kept.length() > 0) {
            for (i in 0 until kept.length()) {
                val one = kept.getJSONObject(i)
                val intent = unmarshal(one.getString("intent")) { Intent.CREATOR.createFromParcel(it) }
                val state = unmarshal(one.getString("state")) { it.readBundle(context.classLoader) }
                push(intent, requestCode = if (one.isNull("requestCode")) null else one.getInt("requestCode"), state = state)
            }
            events.put(JSONObject().put("kind", "restored").put("activities", JSONArray(stack.map { it.activity.localClassName })))
            return
        }
        val intent = m.optString("activity").ifEmpty { null }
            ?.let { Intent().setClassName(context, it) }
            ?: launcher()
            ?: throw Contradicted("the app declares no LAUNCHER activity, and the launch names none")
        start?.let { device.granted(it.permissions) }
        push(intent, requestCode = null)
        start?.let { s -> stack.last().let { e -> Processes.inside(e.process) { s.start(e.activity) } } }
    }

    /**
     * What an uninstall ends with the process, beyond the files: the app's Hilt graph. Its singletons hold what
     * they opened (SQLDelight's driver, a RoomDatabase: the very connection just closed, never reopened), so an
     * app relaunched in this process waited for its data for ever. The next screen asks for the graph and gets
     * a new one. A DataStore the old graph made still counts its file as taken: forgotten too, or the new
     * one refuses to open it. What an app keeps in its own statics (a `preferencesDataStore` delegate's
     * values, a Koin graph) stays: only a new process forgets those.
     */
    private fun forgetGraph() {
        runCatching {
            val app = context.applicationContext
            val holder = app.javaClass.methods.firstOrNull { it.name == "componentManager" && it.parameterCount == 0 } ?: return@runCatching
            val manager = holder.invoke(app)
            val component = generateSequence<Class<*>>(manager.javaClass) { it.superclass }
                .firstNotNullOf { c -> c.declaredFields.firstOrNull { it.name == "component" } }.apply { isAccessible = true }
            component.set(manager, null)
        }.onFailure { println("motu: the app's Hilt graph was not renewed (${it.message}): its singletons outlive this fresh launch") }
        runCatching {
            val storage = Class.forName("androidx.datastore.core.FileStorage")
            val files = storage.getDeclaredField("activeFiles").apply { isAccessible = true }.get(null) as MutableCollection<*>
            synchronized(files) { files.clear() }
        }
    }

    /**
     * The app's own LAUNCHER activity. A debug tool may add one of its own (LeakCanary does), which the
     * system shows as a second icon, in a task of its own: the app's is the one in the app's task.
     */
    private fun launcher(): Intent? {
        val main = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER).setPackage(context.packageName)
        val found = context.packageManager.queryIntentActivities(main, 0).map { it.activityInfo }
        val own = found.firstOrNull { it.taskAffinity == context.applicationInfo.taskAffinity } ?: found.firstOrNull()
        return own?.let { Intent(main).setPackage(null).setClassName(it.packageName, it.name).addFlags(Intent.FLAG_ACTIVITY_NEW_TASK) }
            ?: context.packageManager.getLaunchIntentForPackage(context.packageName)
    }

    /** The class a component names: an `<activity-alias>` (an app with several icons) runs its target's. */
    private fun activityClass(component: android.content.ComponentName): Class<out Activity> {
        val target = runCatching { context.packageManager.getActivityInfo(component, 0).targetActivity }.getOrNull()
        return Class.forName(target ?: component.className).asSubclass(Activity::class.java)
    }

    /**
     * The Activities as the system keeps them when it ends an app's process in the background: each one's
     * Intent and the state it saved (`onSaveInstanceState`: its views, its fragments' back stack and
     * arguments). The top one is paused while it saves, as when the app leaves the screen, and resumed.
     */
    fun savedActivities(): JSONArray {
        val out = JSONArray()
        for (entry in stack) {
            val state = android.os.Bundle()
            val resumed = entry === stack.last() && life == Life.RESUMED
            Processes.inside(entry.process) {
                if (resumed) entry.controller.pause()
                entry.controller.saveInstanceState(state)
                if (resumed) entry.controller.resume().postResume()
            }
            out.put(JSONObject().put("activity", entry.activity.localClassName)
                .put("intent", marshal(entry.activity.localClassName) { entry.intent.writeToParcel(it, 0) })
                .put("state", marshal(entry.activity.localClassName) { it.writeBundle(state) })
                .put("requestCode", entry.requestCode ?: JSONObject.NULL))
        }
        return out
    }

    private fun marshal(what: String, write: (android.os.Parcel) -> Unit): String {
        val p = android.os.Parcel.obtain()
        try {
            write(p)
            return java.util.Base64.getEncoder().encodeToString(p.marshall())
        } catch (e: RuntimeException) {
            throw Contradicted("$what's saved state cannot be kept (${e.message}): it holds what only a running process has")
        } finally { p.recycle() }
    }

    private fun <T> unmarshal(text: String, read: (android.os.Parcel) -> T): T {
        val bytes = java.util.Base64.getDecoder().decode(text)
        val p = android.os.Parcel.obtain()
        try {
            p.unmarshall(bytes, 0, bytes.size)
            p.setDataPosition(0)
            return read(p)
        } finally { p.recycle() }
    }

    private fun push(intent: Intent, requestCode: Int?, state: android.os.Bundle? = null) {
        finger.drop() // the window under it goes away
        val component = intent.component ?: throw Contradicted("cannot start $intent: no component")
        val cls = activityClass(component)
        val below = stack.lastOrNull()
        below?.let { b -> Processes.inside(b.process) { b.controller.pause() } }
        // In its process (android:process), started if it is not running.
        val process = Processes.of(component)
        Processes.front(process)
        val controller = if (state == null) Robolectric.buildActivity(cls, intent).setup() else Robolectric.buildActivity(cls, intent).setup(state)
        below?.let { b -> Processes.inside(b.process) { b.controller.stop() } }
        stack += Entry(controller, intent, requestCode, process)
        life = Life.RESUMED
    }

    /**
     * The device's configuration changed (see [Display]): every Activity takes it as Android delivers
     * it — recreated unless its manifest declares the change. The finger's window goes away with it.
     */
    fun configurationChanged(config: android.content.res.Configuration) {
        if (stack.isEmpty()) return
        finger.drop()
        for (entry in stack) {
            val before = entry.activity
            Processes.inside(entry.process) { entry.controller.configurationChange(config) }
            // A relaunch makes a new window; the sandbox's relaunch does not add it (ActivityThread does,
            // on a device, as it did when this Activity started — `setup()` ends with it).
            if (entry.activity !== before && !entry.activity.window.decorView.isAttachedToWindow) entry.controller.visible()
            events.put(JSONObject().put("kind", "configuration").put("activity", entry.activity.localClassName)
                .put("recreated", entry.activity !== before))
        }
        follow()
    }

    private fun top(): Entry = stack.lastOrNull() ?: throw Contradicted("the app is not running: send app launch first")

    /**
     * A settled tap on a node — a real touch at its centre, through the [finger], so it lands in whichever
     * window is there as a person's would (a dialog over the Activity takes it). The node is looked for in
     * the windows a person can reach, top first: Compose semantics where a window holds Compose, the
     * accessibility tree where it holds Views.
     */
    private fun tap(m: JSONObject) {
        if (!m.has("node") && !m.has("text")) throw Contradicted("app tap needs 'node' or 'text'")
        covered()?.let { throw Contradicted("$it is over the app: answer it (app answer) or go Back first") }
        val decor = top().activity.window.decorView
        var at: Pair<Float, Float>? = null
        for ((w, x0, y0) in reachable(decor).asReversed()) {
            val compose = composeRootIn(w)
            if (compose != null) {
                val node = find(compose) { n ->
                    n.config.contains(SemanticsActions.OnClick) &&
                        (if (m.has("node")) n.id == m.getInt("node") else m.getString("text").let { t -> label(n) == t || accessibleName(n) == t })
                } ?: continue
                val b = node.boundsInWindow
                at = (x0 + (b.left + b.right) / 2) to (y0 + (b.top + b.bottom) / 2)
            } else {
                val v = (if (m.has("node")) ViewSemantics.viewOf(w, m.getInt("node")) else ViewSemantics.clickableByText(w, m.getString("text"))) ?: continue
                val (cx, cy) = ViewSemantics.centreInWindow(v)
                at = (x0 + cx) to (y0 + cy)
            }
            break
        }
        val (x, y) = at ?: throw Contradicted("no clickable node ${if (m.has("node")) "#" + m.get("node") else "\"" + m.optString("text") + "\""} on ${top().activity.localClassName}")
        finger.drop()
        finger.apply(decor, JSONObject().put("phase", "down").put("x", x.toDouble()).put("y", y.toDouble()))
        finger.apply(decor, JSONObject().put("phase", "up").put("x", x.toDouble()).put("y", y.toDouble()))
        afterInput()
    }

    /**
     * The windows a person can reach, bottom to top, each with where it sits (base px): the Activity's and
     * every dialog or popup over it — from the top-most touch-modal one up, since a dialog keeps every
     * touch from what is under it.
     */
    private fun reachable(decor: View): List<Triple<View, Float, Float>> {
        val above = Windows.above(decor)
        val modal = above.indexOfLast { it.touchModal }
        val shown = if (modal >= 0) above.drop(modal).map { Triple(it.root, it.x.toFloat(), it.y.toFloat()) }
            else listOf(Triple(decor.rootView, 0f, 0f)) + above.map { Triple(it.root, it.x.toFloat(), it.y.toFloat()) }
        return shown
    }

    /** The screen's semantics: each reachable window's, its nodes placed where the window sits. */
    private fun screenSemantics(decor: View): JSONObject {
        val text = StringBuilder()
        val nodes = JSONArray()
        for ((w, x0, y0) in reachable(decor)) {
            val compose = composeRootIn(w)
            val one = if (compose != null) Semantics.describe(compose) else ViewSemantics.describe(w)
            if (text.isNotEmpty()) text.append('\n')
            text.append(one.optString("text"))
            val ns = one.getJSONArray("nodes")
            for (i in 0 until ns.length()) {
                val n = ns.getJSONObject(i)
                val b = n.getJSONArray("bounds")
                n.put("bounds", JSONArray().put(b.getDouble(0) + x0).put(b.getDouble(1) + y0).put(b.get(2)).put(b.get(3)))
                nodes.put(n)
            }
        }
        return JSONObject().put("text", text.toString().trim())
            .put("size", JSONArray().put(decor.rootView.width).put(decor.rootView.height)).put("nodes", nodes)
    }

    private fun composeRootIn(root: View): SemanticsNode? {
        fun find(v: View): ViewRootForTest? {
            if (v is ViewRootForTest) return v
            if (v is ViewGroup) for (i in 0 until v.childCount) find(v.getChildAt(i))?.let { return it }
            return null
        }
        return find(root)?.semanticsOwner?.rootSemanticsNode
    }

    private fun back() {
        // Back under the system's sheet or dialog dismisses it; in another app, it returns to this one.
        if (device.pending != null) { answer(JSONObject().put("choice", "dismiss")); return }
        device.outside?.let { other ->
            val deliver = device.returning
            device.outside = null
            device.returning = null
            events.put(JSONObject().put("kind", "device").put("service", "intent").put("level", "info")
                .put("text", "Back from ${other.optString("app")} to the app"))
            backToApp(deliver)
            return
        }
        // Back goes to the top window first: a dialog or a menu over the Activity closes, as on a device.
        val over = Windows.above(top().activity.window.decorView).lastOrNull { it.focusable }
        if (over != null) {
            val t = android.os.SystemClock.uptimeMillis()
            for (action in listOf(android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.ACTION_UP)) {
                over.root.dispatchKeyEvent(android.view.KeyEvent(t, t, action, android.view.KeyEvent.KEYCODE_BACK, 0))
            }
            return
        }
        val activity = top().activity
        if (Windows.backInViews(activity)) return
        if (activity is ComponentActivity) activity.onBackPressedDispatcher.onBackPressed() else activity.finish()
    }

    /** Settle, then do what the app asked for, until it asks for nothing more; then the top window has the focus. */
    /**
     * [lenient] (a lab's request, Lab.kt): settled as a check's is, except that an endless animation — a
     * button that breathes, a spinner — does not refuse it: a person's next tap does not wait for one either.
     */
    private fun follow(settleFirst: Boolean = true, live: Boolean = false, lenient: Boolean = false) {
        try { followSteps(settleFirst, live, lenient) } finally { syncFocus() }
    }

    private var focused: java.lang.ref.WeakReference<View>? = null

    /**
     * WINDOW FOCUS, as the window manager gives it: to the top focusable window of the app in front (a
     * dialog over the Activity takes it), and to none while the system's UI or another app covers it.
     * The sandbox gives focus to nothing by itself, and a text field draws no cursor without it.
     */
    private fun syncFocus() {
        val entry = stack.lastOrNull()
        val want: View? = if (entry == null || covered() != null) null else {
            val decor = entry.activity.window.decorView
            Windows.above(decor).lastOrNull { it.focusable }?.root ?: decor.rootView
        }
        val had = focused?.get()
        if (had === want && want?.hasWindowFocus() != false) return
        if (had != null && had !== want) Windows.windowFocus(had, false)
        if (want != null) Windows.windowFocus(want, true)
        focused = want?.let { java.lang.ref.WeakReference(it) }
    }

    private fun followSteps(settleFirst: Boolean, live: Boolean, lenient: Boolean = false) {
        repeat(20) { i ->
            // LIVE, an animation still running when the next Activity opens is the live frames' to show, not
            // a reason to refuse the finger: only a settled tap (a check's) must end on a state at rest.
            if (settleFirst || i > 0) {
                if (live || lenient) try { settle() } catch (e: Contradicted) { if (live) println("motu renderer: live tap, not at rest yet: ${e.message}") }
                else settle()
            }
            // Settled (not live): what the UI put off by a moment runs, as a device's next moment runs it —
            // a ListView's click comes after its pressed-state delay, a GestureDetector's single tap after
            // the double-tap window. Live, the ticks' own time does that (see [followIfPending]).
            if (!live) runSoon()
            if (live && i == 0) runDue() else shadowOf(Looper.getMainLooper()).idle()
            noteToasts()
            val entry = stack.lastOrNull() ?: return
            val activity = entry.activity
            // Under the system's sheet or another app, the app waits for the person: nothing to follow.
            if (covered() != null) { device.observe(null); return }
            val shadow = shadowOf(activity)
            if (activity.isFinishing) {
                // A ROUTER starts the next screen and finishes in one go (`startActivity(next); finish()`):
                // what it started still comes up, as on a device, where the finishing one only leaves.
                val next = startedBy(shadow)?.first
                pop(entry)
                if (next != null && next.action != Device.REQUEST_PERMISSIONS) bringUp(next, null, entry)
                return@repeat
            }
            device.observe(activity)?.let { show(it, entry); return }
            val (started, requestCode) = startedBy(shadow) ?: return
            // The permission dialog's own start: the device answers the request itself (see [Device]).
            if (started.action == Device.REQUEST_PERMISSIONS) return@repeat
            if (!bringUp(started, requestCode, entry)) return
        }
        throw Contradicted("the app kept starting Activities (20 in a row): a navigation loop?")
    }

    /** The next Activity [shadow]'s Activity started, and its request code when it asked for a result. */
    private fun startedBy(shadow: org.robolectric.shadows.ShadowActivity): Pair<Intent, Int?>? {
        val forResult = shadow.nextStartedActivityForResult
        val started = forResult?.intent ?: shadow.nextStartedActivity ?: return null
        if (forResult != null) {
            // The same start is in the plain list too: take it, so it is not followed twice.
            shadow.peekNextStartedActivity()?.takeIf { it.filterEquals(started) }?.let { shadow.nextStartedActivity }
        }
        return started to forResult?.requestCode
    }

    /** An Activity [from] started [started]: the app's own comes up; another app's covers it. False: stop following. */
    private fun bringUp(started: Intent, requestCode: Int?, from: Entry): Boolean {
        val resolved = started.component
            ?: context.packageManager.resolveActivity(started, 0)?.activityInfo
                ?.takeIf { it.packageName == context.packageName }
                ?.let { android.content.ComponentName(it.packageName, it.name) }
        if (resolved != null && resolved.packageName == context.packageName) {
            push(Intent(started).setComponent(resolved), requestCode)
        } else {
            leaves(started, requestCode)?.let { show(it, from); if (covered() != null) return false }
        }
        return true
    }

    /** The top Activity finished: it leaves, and its answer goes to the Activity below if it asked for one. */
    private fun pop(entry: Entry) {
        finger.drop()
        stack.removeAt(stack.size - 1)
        val done = shadowOf(entry.activity)
        val resultCode = done.resultCode
        val data = done.resultIntent
        Processes.inside(entry.process) { entry.controller.pause().stop().destroy() }
        events.put(JSONObject().put("kind", "finished").put("activity", entry.activity.localClassName)
            .put("result", if (entry.requestCode != null) resultName(resultCode) else JSONObject.NULL))
        val below = stack.lastOrNull() ?: return reap()
        Processes.front(below.process)
        if (entry.requestCode != null) shadowOf(below.activity).receiveResult(entry.intent, resultCode, data)
        below.controller.restart().resume()
        reap()
    }

    /**
     * The processes the app ended (`Process.killProcess`, as a game's Activity does in its onDestroy) take their Activities
     * with them, with no callback, as on a device; the one now in front comes back.
     */
    private fun reap() {
        val gone = Processes.killed()
        if (gone.isEmpty()) return
        val top = stack.lastOrNull()
        stack.removeAll { it.process in gone }
        events.put(JSONObject().put("kind", "processEnded").put("processes", JSONArray(gone)))
        val now = stack.lastOrNull() ?: return
        Processes.front(now.process)
        if (now !== top) {
            finger.drop()
            now.controller.restart().resume()
            life = Life.RESUMED
        }
    }

    private fun resultName(code: Int) = when (code) {
        Activity.RESULT_OK -> "ok"
        Activity.RESULT_CANCELED -> "canceled"
        else -> code.toString()
    }

    /** What covers the app, in words: the system's sheet or dialog, or another app. Null: the app is in front. */
    private fun covered(): String? = device.pending?.let { "the system's ${it.json.optString("kind")}" }
        ?: device.outside?.let { "${it.optString("app")} (another app)" }

    /**
     * The system shows [p] over the app: the app pauses under a sheet or a dialog, and stops under a
     * full-screen app (the camera, a picker), as on a phone. An Intent one app takes opens it at once.
     */
    private fun show(p: Device.Pending, entry: Entry) {
        finger.drop()
        if (p.json.optString("kind") == "open") { settleAnswer(p.answer(JSONObject(), entry.activity)); return }
        device.pending = p
        syncFocus() // the system's dialog takes the focus before the app pauses
        lifeTo(if (p.stops) Life.STOPPED else Life.PAUSED)
    }

    private fun lifeTo(target: Life) {
        val c = top().controller
        if (life == Life.RESUMED && target != Life.RESUMED) { c.pause(); life = Life.PAUSED }
        if (life == Life.PAUSED && target == Life.STOPPED) { c.stop(); life = Life.STOPPED }
    }

    /** The app comes back to the front: started again if it was stopped, told [deliver] (a result), then resumed. */
    private fun backToApp(deliver: ((Activity) -> Unit)?) {
        val e = top()
        if (life == Life.STOPPED) { e.controller.restart(); life = Life.PAUSED }
        deliver?.invoke(e.activity)
        if (life != Life.RESUMED) { e.controller.resume(); life = Life.RESUMED }
    }

    /** The person answers what the system shows (`choice`, and what it carries: a photo, files, a precision). */
    private fun answer(m: JSONObject) {
        val p = device.pending ?: throw Contradicted("nothing is asking: no system sheet, dialog or app is open over the app")
        if (m.has("id") && m.getInt("id") != p.id) throw Contradicted("request #${m.get("id")} is not the one on screen (#${p.id})")
        settleAnswer(p.answer(m, top().activity))
    }

    private fun settleAnswer(a: Device.Answer) {
        device.pending = a.next
        if (a.next != null) return
        if (a.opens != null) {
            lifeTo(Life.STOPPED)
            device.outside = a.opens
            device.returning = a.deliver
            return
        }
        backToApp(a.deliver)
    }

    /**
     * LIVE: what the page has not been told — a witness, a toast, a request the system now shows, another
     * app opened, or the state a lifted finger is owed ([owedSince]) — as an app reply, or null when there
     * is nothing new. [moving]: the app still animates, or a finger is down.
     */
    fun news(moving: Boolean): JSONObject? {
        if (stack.isEmpty()) return null
        val owed = owedSince?.let { !moving || (!finger.held && android.os.SystemClock.uptimeMillis() - it >= OWED_AT_MOST_MS) } ?: false
        if (!hasNews() && !owed) return null
        return reply(-1)
    }

    private fun hasNews(): Boolean {
        noteToasts()
        return events.length() > 0 || told.first != device.pending?.id || told.second !== device.outside
    }

    /** An Intent no Activity of the app answers: what the system shows for it ([Device]), or only reported. */
    private fun leaves(intent: Intent, requestCode: Int?): Device.Pending? {
        device.install()
        device.leaving(intent, requestCode)?.let { return it }
        val inner = if (intent.action == Intent.ACTION_CHOOSER) {
            @Suppress("DEPRECATION") intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
        } else null
        val shown = inner ?: intent
        val extras = JSONObject()
        shown.extras?.keySet()?.forEach { k -> shown.extras?.get(k)?.let { if (it is String || it is Number || it is Boolean) extras.put(k, it) } }
        // A chooser's title is the app's own words for the sheet ("Share your count"): what a person reads.
        val title = if (inner != null) intent.getCharSequenceExtra(Intent.EXTRA_TITLE)?.toString() else null
        events.put(JSONObject().put("kind", "intent").put("chooser", inner != null).put("title", title ?: JSONObject.NULL)
            .put("action", shown.action ?: JSONObject.NULL).put("type", shown.type ?: JSONObject.NULL).put("extras", extras))
        return null
    }

    private fun noteToasts() {
        val shown = ShadowToast.shownToastCount()
        if (shown > toasts) {
            events.put(JSONObject().put("kind", "toast").put("text", ShadowToast.getTextOfLatestToast() ?: JSONObject.NULL))
            toasts = shown
        }
    }

    private fun reply(seq: Int): JSONObject {
        val entry = stack.lastOrNull()
        val out = JSONObject().put("type", "settled").put("seq", seq).put("slot", "app")
            .put("stack", JSONArray().also { a -> stack.forEach { a.put(it.activity.localClassName) } })
            .put("happened", JSONArray(events.toString()))
        while (events.length() > 0) events.remove(0)
        out.put("device", device.state())
        SystemBars.describe(entry?.activity)?.let { out.put("bars", it) }
        device.pending?.let { out.put("pending", JSONObject(it.json.toString()).put("id", it.id)) }
        device.outside?.let { out.put("outside", it) }
        told = device.pending?.id to device.outside
        owedSince = null
        if (entry == null) return out.put("activity", JSONObject.NULL)
        out.put("activity", entry.activity.localClassName).put("title", entry.activity.title?.toString() ?: JSONObject.NULL)
            .put("density", entry.activity.resources.displayMetrics.density.toDouble())
        out.put("semantics", screenSemantics(entry.activity.window.decorView))
        if (observing.isNotEmpty()) out.put("composed", composed(entry.activity))
        return out
    }

    /** Each observed composable the activity's composition holds, with its JSON-able arguments. */
    private fun composed(activity: Activity): JSONArray {
        val out = JSONArray()
        viewsComposed(activity, out)
        fun find(v: View): View? {
            if (v is ViewRootForTest) return v
            if (v is ViewGroup) for (i in 0 until v.childCount) find(v.getChildAt(i))?.let { return it }
            return null
        }
        val view = find(activity.window.decorView) ?: return out
        @Suppress("UNCHECKED_CAST")
        val tables = view.getTag(androidx.compose.ui.R.id.inspection_slot_table_set) as? Set<CompositionData> ?: return out
        // A group records the function's NAME and the file it is CALLED from (SettingsScreen@SettingsActivity.kt),
        // not the file it is defined in: so a target is matched by its function's name, and two observed
        // targets sharing a name are left out rather than guessed between.
        val byName = observing.groupBy { it.substringAfterLast('.') }.filterValues { it.size == 1 }.mapValues { it.value.single() }
        // The composition's own groups, named as asTree() names them (a group holding a node has no
        // name; the others, their source information's function), without what asTree() also builds
        // for every group and this never reads: parameters by reflection, bounds, a Group per group.
        fun walk(g: CompositionGroup) {
            if (g.node == null) g.sourceInfo?.let(::groupName)?.let { byName[it] }?.let { target ->
                out.put(JSONObject().put("target", target).put("args", argsOf(target, g.data.firstOrNull())))
            }
            for (c in g.compositionGroups) walk(c)
        }
        // asTree() starts from the first root group: so does this.
        for (t in tables.toList()) t.compositionGroups.firstOrNull()?.let(::walk)
        return out
    }

    /**
     * A group's function name from its source information, parsed by Compose's own parser ONCE per
     * call site: the string is a constant of the call site, so it is the same instance every time
     * (an identity map, no hashing of long strings). Parsing every group's on every request was half
     * of what a tap cost a renderer that interprets: in the in-browser JVM, a state answer took 0.9 s
     * through asTree(), 0.1 s this way (android-hello's recorded lagoon session, same answers).
     */
    @OptIn(androidx.compose.runtime.tooling.ComposeToolingApi::class)
    private fun groupName(info: String): String? {
        val hit = groupNames[info]
        if (hit != null) return hit as? String
        val name = try { parseSourceInformation(info)?.functionName } catch (e: Throwable) { null }
        groupNames[info] = name ?: NO_NAME
        return name
    }

    private val groupNames = java.util.IdentityHashMap<String, Any>()
    private val NO_NAME = Any()

    /**
     * The same for a VIEWS app: an observed layout (`pkg:layout/name`) is shown when every one of its places
     * is in the Activity's window, and an observed Fragment when the Activity's fragment manager holds one
     * of that class — with the arguments the app built it with: its arguments Bundle, where it names them
     * as its factory's parameters (`newInstance(int expected)` keeping `expected`).
     */
    private fun viewsComposed(activity: Activity, out: JSONArray) {
        for (target in observing) {
            val layout = runCatching { LayoutRoot.resolveOrNull(target) }.getOrNull() ?: continue
            val res = activity.resources
            val pkg = target.substringBefore(':')
            if (layout.places.all { activity.findViewById<View>(res.getIdentifier(it, "id", pkg)) != null }) {
                out.put(JSONObject().put("target", target).put("args", JSONObject()))
            }
        }
        val fm = (activity as? androidx.fragment.app.FragmentActivity)?.supportFragmentManager ?: return
        fun walk(f: androidx.fragment.app.Fragment) {
            val target = f.javaClass.name
            if (target in observing && f.isAdded) {
                val args = JSONObject()
                val names = (ViewIsland.resolveOrNull(target)?.factoryParameters ?: emptyList())
                f.arguments?.let { b -> for (n in names) if (b.containsKey(n)) { @Suppress("DEPRECATION") jsonable(b.get(n))?.let { args.put(n, it) } } }
                out.put(JSONObject().put("target", target).put("args", args))
            }
            f.childFragmentManager.fragments.forEach(::walk)
        }
        fm.fragments.forEach(::walk)
    }

    /**
     * The arguments a composable was last called with, by parameter name. Compose keeps them in the
     * group's restart lambda — `{ StepPicker(step, onStep, onSave, ...) }` — whose captured fields are
     * the parameters in declared order, followed by the compiler's own `$changed`/`$default` ints. The
     * names are the function's own, from its Kotlin metadata (as a binding reads them). Only values a
     * key can hold are reported; a lambda or a state holder is left out.
     */
    private fun argsOf(target: String, scope: Any?): JSONObject {
        val args = JSONObject()
        val names = try { IslandBinding.resolve(target).params.map { it.name } } catch (e: Throwable) { return args }
        scope ?: return args
        val block = try {
            scope.javaClass.declaredFields.firstOrNull { it.name == "block" }?.apply { isAccessible = true }?.get(scope)
        } catch (e: Throwable) { null } ?: return args
        val captured = block.javaClass.declaredFields
            .filter { it.name.startsWith("arg$") }
            .sortedBy { it.name.removePrefix("arg$").toIntOrNull() ?: Int.MAX_VALUE }
        if (captured.size < names.size) return args
        names.forEachIndexed { i, name ->
            val v = try { captured[i].apply { isAccessible = true }.get(block) } catch (e: Throwable) { return@forEachIndexed }
            jsonable(v)?.let { args.put(name, it) }
        }
        return args
    }

    private fun jsonable(v: Any?): Any? = Values.encode(v)

    private fun semanticsRoot(activity: Activity): SemanticsNode? {
        fun find(v: View): ViewRootForTest? {
            if (v is ViewRootForTest) return v
            if (v is ViewGroup) for (i in 0 until v.childCount) find(v.getChildAt(i))?.let { return it }
            return null
        }
        return find(activity.window.decorView)?.semanticsOwner?.rootSemanticsNode
    }

    private fun find(n: SemanticsNode, match: (SemanticsNode) -> Boolean): SemanticsNode? {
        if (match(n)) return n
        for (c in n.children) find(c, match)?.let { return it }
        return null
    }

    private fun label(n: SemanticsNode): String? =
        n.config.getOrNull(SemanticsProperties.Text)?.joinToString(" ") { it.text }

    /** What TalkBack names [n] by when the app gave it one: its content description (an icon button's, a
     *  "Mark paid" whose description says which transfer). A tap by text matches it as well as the text. */
    private fun accessibleName(n: SemanticsNode): String? =
        n.config.getOrNull(SemanticsProperties.ContentDescription)?.joinToString(" ")
}
