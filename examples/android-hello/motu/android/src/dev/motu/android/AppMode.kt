package dev.motu.android

import android.app.Activity
import android.content.Intent
import android.os.Looper
import android.view.MotionEvent
import android.view.View
import android.view.ViewGroup
import androidx.activity.ComponentActivity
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
    private class Entry(val controller: ActivityController<out Activity>, val intent: Intent, val requestCode: Int?) {
        val activity: Activity get() = controller.get()
    }

    private val stack = ArrayList<Entry>()
    private val events = JSONArray()
    private var toasts = 0
    private val context get() = ApplicationProvider.getApplicationContext<android.app.Application>()

    /** The window the device shows: the top Activity's, or null when the app is not running. */
    val window: View? get() = stack.lastOrNull()?.activity?.window?.decorView

    fun handle(seq: Int, m: JSONObject): JSONObject {
        when (val action = m.optString("action")) {
            "launch" -> launch(m)
            "tap" -> tap(m)
            "pointer" -> {
                val phase = finger.apply(window ?: throw Contradicted("the app is not running: send app launch first"), m)
                afterInput()
                if (phase != "up") {
                    return JSONObject().put("type", "settled").put("seq", seq).put("slot", "app").put("live", true).put("phase", phase)
                }
                // What the finger did is the app's: a click may start or finish an Activity. Only then is
                // there something to settle — a scroll's fling keeps going in the ticks.
                follow(settleFirst = false)
                return reply(seq)
            }
            "key", "text" -> {
                // The page's keyboard on the top window (see Keyboard): live, the ticks show it.
                val view = window ?: throw Contradicted("the app is not running: send app launch first")
                keyboard.catchUp()
                if (action == "key") keyboard.key(view, m) else keyboard.text(view, m)
                return JSONObject().put("type", "settled").put("seq", seq).put("slot", "app").put("live", true)
            }
            "back" -> back()
            "state" -> {}
            else -> throw Contradicted("app action '$action': one of launch, tap, pointer, key, text, back, state (the display: NRP display)")
        }
        follow()
        return reply(seq)
    }

    private fun launch(m: JSONObject) {
        while (stack.isNotEmpty()) stack.removeAt(stack.size - 1).controller.pause().stop().destroy()
        if (m.optBoolean("fresh", false)) {
            // A first launch: the app's stored data gone, as after a fresh install.
            java.io.File(context.dataDir, "shared_prefs").listFiles()?.forEach { context.deleteSharedPreferences(it.name.removeSuffix(".xml")) }
        }
        val intent = m.optString("activity").ifEmpty { null }
            ?.let { Intent().setClassName(context, it) }
            ?: context.packageManager.getLaunchIntentForPackage(context.packageName)
            ?: throw Contradicted("the app declares no LAUNCHER activity, and the launch names none")
        push(intent, requestCode = null)
    }

    private fun push(intent: Intent, requestCode: Int?) {
        finger.drop() // the window under it goes away
        val component = intent.component ?: throw Contradicted("cannot start $intent: no component")
        val cls = Class.forName(component.className).asSubclass(Activity::class.java)
        stack.lastOrNull()?.controller?.pause()
        val controller = Robolectric.buildActivity(cls, intent).setup()
        stack.lastOrNull()?.controller?.stop()
        stack += Entry(controller, intent, requestCode)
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
            entry.controller.configurationChange(config)
            // A relaunch makes a new window; the sandbox's relaunch does not add it (ActivityThread does,
            // on a device, as it did when this Activity started — `setup()` ends with it).
            if (entry.activity !== before && !entry.activity.window.decorView.isAttachedToWindow) entry.controller.visible()
            events.put(JSONObject().put("kind", "configuration").put("activity", entry.activity.localClassName)
                .put("recreated", entry.activity !== before))
        }
        follow()
    }

    private fun top(): Entry = stack.lastOrNull() ?: throw Contradicted("the app is not running: send app launch first")

    private fun tap(m: JSONObject) {
        val root = semanticsRoot(top().activity) ?: throw Contradicted("${top().activity.localClassName} shows no Compose content")
        val node = find(root) { n ->
            n.config.contains(SemanticsActions.OnClick) && when {
                m.has("node") -> n.id == m.getInt("node")
                m.has("text") -> label(n) == m.getString("text")
                else -> throw Contradicted("app tap needs 'node' or 'text'")
            }
        } ?: throw Contradicted("no clickable node ${if (m.has("node")) "#" + m.get("node") else "\"" + m.optString("text") + "\""} on ${top().activity.localClassName}")
        val b = node.boundsInWindow
        val x = (b.left + b.right) / 2
        val y = (b.top + b.bottom) / 2
        val view = window!!
        val t = android.os.SystemClock.uptimeMillis()
        for (action in listOf(MotionEvent.ACTION_DOWN, MotionEvent.ACTION_UP)) {
            val ev = MotionEvent.obtain(t, t, action, x, y, 0)
            ev.source = android.view.InputDevice.SOURCE_TOUCHSCREEN
            try { view.dispatchTouchEvent(ev) } finally { ev.recycle() }
        }
        afterInput()
    }

    private fun back() {
        val activity = top().activity
        if (activity is ComponentActivity) activity.onBackPressedDispatcher.onBackPressed() else activity.finish()
    }

    /** Settle, then do what the app asked for, until it asks for nothing more. */
    private fun follow(settleFirst: Boolean = true) {
        repeat(20) { i ->
            if (settleFirst || i > 0) settle()
            shadowOf(Looper.getMainLooper()).idle()
            noteToasts()
            val entry = stack.lastOrNull() ?: return
            val activity = entry.activity
            if (activity.isFinishing) { pop(entry); return@repeat }
            val shadow = shadowOf(activity)
            val forResult = shadow.nextStartedActivityForResult
            val started = forResult?.intent ?: shadow.nextStartedActivity ?: return
            if (forResult != null) {
                // The same start is in the plain list too: take it, so it is not followed twice.
                shadow.peekNextStartedActivity()?.takeIf { it.filterEquals(started) }?.let { shadow.nextStartedActivity }
            }
            val resolved = started.component
                ?: context.packageManager.resolveActivity(started, 0)?.activityInfo
                    ?.takeIf { it.packageName == context.packageName }
                    ?.let { android.content.ComponentName(it.packageName, it.name) }
            if (resolved != null && resolved.packageName == context.packageName) {
                push(Intent(started).setComponent(resolved), forResult?.requestCode)
            } else {
                leaves(started)
            }
        }
        throw Contradicted("the app kept starting Activities (20 in a row): a navigation loop?")
    }

    /** The top Activity finished: it leaves, and its answer goes to the Activity below if it asked for one. */
    private fun pop(entry: Entry) {
        finger.drop()
        stack.removeAt(stack.size - 1)
        val done = shadowOf(entry.activity)
        val resultCode = done.resultCode
        val data = done.resultIntent
        entry.controller.pause().stop().destroy()
        events.put(JSONObject().put("kind", "finished").put("activity", entry.activity.localClassName)
            .put("result", if (entry.requestCode != null) resultName(resultCode) else JSONObject.NULL))
        val below = stack.lastOrNull() ?: return
        if (entry.requestCode != null) shadowOf(below.activity).receiveResult(entry.intent, resultCode, data)
        below.controller.restart().resume()
    }

    private fun resultName(code: Int) = when (code) {
        Activity.RESULT_OK -> "ok"
        Activity.RESULT_CANCELED -> "canceled"
        else -> code.toString()
    }

    /** An Intent no Activity of the app answers: it leaves the app (a chooser, another app). Reported. */
    private fun leaves(intent: Intent) {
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
        if (entry == null) return out.put("activity", JSONObject.NULL)
        out.put("activity", entry.activity.localClassName).put("title", entry.activity.title?.toString() ?: JSONObject.NULL)
            .put("density", entry.activity.resources.displayMetrics.density.toDouble())
        semanticsRoot(entry.activity)?.let { out.put("semantics", Semantics.describe(it)) }
        return out
    }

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
}
