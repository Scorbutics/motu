package dev.motu.android

import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import org.json.JSONObject

/**
 * The fingers on the window the device shows (NRP `pointer`): the page's pointer events, as the
 * touchscreen's `MotionEvent`s — DOWN, POINTER_DOWN, MOVE…, POINTER_UP, UP or CANCEL — dispatched to
 * the window's root view, one stream for every finger, as a touchscreen reports them.
 *
 * Nothing here knows what is under the fingers. A press, a click, a drag that slides off a button and
 * cancels it, a scroll and the fling after it, a pinch are the app's own handling of the stream
 * (Compose's touch slop, its velocity tracker, its clickable, its transform detector). Coordinates are
 * window px.
 *
 * `scroll {x, y, vscroll, hscroll}` is not a finger: it is a mouse wheel over x,y — Android's own
 * `ACTION_SCROLL` from a mouse, the wheel in notches on AXIS_VSCROLL / AXIS_HSCROLL (positive: up /
 * right), delivered as a generic motion event the way a device delivers a mouse's. A scroll container
 * scrolls by it as it does on a device with a mouse; nothing here scrolls anything.
 *
 * A message names its finger with `id` (the page's pointer id; 0 when absent). Each gets the lowest
 * Android pointer id free, as a device assigns them. A move may carry `pointers: [{id, x, y}]`, every
 * finger that moved since the last one; one MOVE goes out with all fingers at their latest places.
 *
 * TIME is the fingers' own. A message may carry `t`, when the page saw the event (ms, any clock): the
 * stream is then laid on the sandbox's clock from the first DOWN, with the gaps the person made. Stamped
 * with the sandbox's clock alone, the moves of a flick would arrive at nearly the same instant and the
 * up after whatever a tick advanced, and the velocity tracker (which takes a pointer still for 40 ms as
 * stopped) would see no fling.
 */
class Finger {
    private class Touch(val androidId: Int, var x: Float, var y: Float)

    /** The fingers down, in the order they went down (a MotionEvent's pointer index order). */
    private val down = LinkedHashMap<Int, Touch>()
    private var downTime = -1L
    private var target: View? = null
    /** Where [target]'s window sits in the base window (a dialog, a popup): its events are in its own px. */
    private var offX = 0f
    private var offY = 0f
    private var pageT0 = Double.NaN // the page's time of the first DOWN
    private var lastTime = 0L       // the last event's time (sandbox ms): the stream never goes back

    /** True between the first DOWN and the last UP (or a CANCEL). */
    val held: Boolean get() = down.isNotEmpty()

    /**
     * Applies `{phase: down | move | up | cancel, id?, x?, y?, pointers?, t?}` to [view]. Returns the
     * phase applied: `up` only when the LAST finger lifts (the gesture ends); a finger that lifts while
     * others stay is `lift`.
     */
    fun apply(view: View, m: JSONObject): String {
        val phase = m.optString("phase")
        val id = m.optInt("id", 0)
        when (phase) {
            "down" -> {
                if (!m.has("x") || !m.has("y")) throw Contradicted("pointer down needs x and y (window px)")
                val x = m.getDouble("x").toFloat()
                val y = m.getDouble("y").toFloat()
                if (down.containsKey(id)) {
                    // The page lost this finger's up (the pointer left the tab): the stream broke, and a
                    // device cancels the gesture when it does.
                    cancel()
                }
                if (down.isEmpty()) {
                    downTime = SystemClock.uptimeMillis()
                    lastTime = downTime
                    pageT0 = m.optDouble("t", Double.NaN)
                    // The window under the finger, as the window manager picks it (see Windows): a dialog or
                    // a menu over the Activity takes the gesture; a menu the finger misses is told so.
                    val (win, watchers) = Windows.touchTarget(view, x, y)
                    for (w in watchers) outside(w, x, y)
                    target = win?.root ?: view
                    offX = (win?.x ?: 0).toFloat()
                    offY = (win?.y ?: 0).toFloat()
                    down[id] = Touch(0, x, y)
                    send(MotionEvent.ACTION_DOWN, downTime)
                } else {
                    val free = (0..down.size).first { a -> down.values.none { it.androidId == a } }
                    down[id] = Touch(free, x, y)
                    send(MotionEvent.ACTION_POINTER_DOWN or (indexOf(id) shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), timeOf(m))
                }
            }
            "move" -> {
                requireHeld(phase)
                val moved = m.optJSONArray("pointers")
                if (moved != null) {
                    for (i in 0 until moved.length()) {
                        val p = moved.getJSONObject(i)
                        down[p.optInt("id", 0)]?.let { it.x = p.getDouble("x").toFloat(); it.y = p.getDouble("y").toFloat() }
                    }
                } else {
                    val t = down[id] ?: throw Contradicted("pointer move: finger $id is not down")
                    if (m.has("x")) t.x = m.getDouble("x").toFloat()
                    if (m.has("y")) t.y = m.getDouble("y").toFloat()
                }
                send(MotionEvent.ACTION_MOVE, timeOf(m))
            }
            "up" -> {
                requireHeld(phase)
                val t = down[id] ?: throw Contradicted("pointer up: finger $id is not down")
                if (m.has("x")) t.x = m.getDouble("x").toFloat()
                if (m.has("y")) t.y = m.getDouble("y").toFloat()
                val time = timeOf(m)
                if (down.size == 1) {
                    send(MotionEvent.ACTION_UP, time)
                    release()
                    return "up"
                }
                send(MotionEvent.ACTION_POINTER_UP or (indexOf(id) shl MotionEvent.ACTION_POINTER_INDEX_SHIFT), time)
                down.remove(id)
                return "lift"
            }
            "cancel" -> { if (held) send(MotionEvent.ACTION_CANCEL, timeOf(m)); release() }
            "scroll" -> {
                if (!m.has("x") || !m.has("y")) throw Contradicted("pointer scroll needs x and y (window px)")
                val wx = m.getDouble("x").toFloat()
                val wy = m.getDouble("y").toFloat()
                val win = Windows.touchTarget(view, wx, wy).first
                wheel(win?.root ?: view, wx - (win?.x ?: 0), wy - (win?.y ?: 0),
                    m.optDouble("vscroll", 0.0).toFloat(), m.optDouble("hscroll", 0.0).toFloat())
            }
            else -> throw Contradicted("pointer phase '$phase': one of down, move, up, cancel, scroll")
        }
        return phase
    }

    /** A mouse wheel at x,y: one ACTION_SCROLL from a mouse, hovering where the pointer is. */
    private fun wheel(view: View, x: Float, y: Float, vscroll: Float, hscroll: Float) {
        val now = SystemClock.uptimeMillis()
        val props = arrayOf(MotionEvent.PointerProperties().apply { id = 0; toolType = MotionEvent.TOOL_TYPE_MOUSE })
        val coords = arrayOf(MotionEvent.PointerCoords().apply {
            this.x = x; this.y = y
            setAxisValue(MotionEvent.AXIS_VSCROLL, vscroll)
            setAxisValue(MotionEvent.AXIS_HSCROLL, hscroll)
        })
        val ev = MotionEvent.obtain(now, now, MotionEvent.ACTION_SCROLL, 1, props, coords, 0, 0, 1f, 1f, 0, 0,
            InputDevice.SOURCE_MOUSE, 0)
        try { view.dispatchGenericMotionEvent(ev) } finally { ev.recycle() }
    }

    /** ACTION_OUTSIDE to a window that asked to know of touches outside it (a popup menu closes). */
    private fun outside(w: Windows.Win, x: Float, y: Float) {
        val ev = MotionEvent.obtain(downTime, downTime, MotionEvent.ACTION_OUTSIDE, x - w.x, y - w.y, 0)
        ev.source = InputDevice.SOURCE_TOUCHSCREEN
        try { w.root.dispatchTouchEvent(ev) } finally { ev.recycle() }
    }

    /** Lifts every finger without a gesture (the window they were on went away). */
    fun drop() {
        if (held) runCatching { send(MotionEvent.ACTION_CANCEL, lastTime) }
        release()
    }

    private fun cancel() {
        send(MotionEvent.ACTION_CANCEL, lastTime)
        release()
    }

    private fun requireHeld(phase: String) {
        if (!held) throw Contradicted("pointer $phase: no finger is down (send down first)")
    }

    private fun release() {
        down.clear()
        downTime = -1L
        target = null
        offX = 0f
        offY = 0f
    }

    private fun indexOf(id: Int) = down.keys.indexOf(id)

    /** The event's time on the sandbox's clock: the page's gap since the first DOWN, else the clock now. */
    private fun timeOf(m: JSONObject): Long {
        val t = m.optDouble("t", Double.NaN)
        val at = if (t.isNaN() || pageT0.isNaN()) SystemClock.uptimeMillis() else downTime + Math.round(t - pageT0)
        return maxOf(at, lastTime)
    }

    /** One event with every finger down, at its latest place. */
    private fun send(action: Int, time: Long) {
        val view = target ?: return
        lastTime = time
        val touches = down.values.toList()
        val props = Array(touches.size) { i ->
            MotionEvent.PointerProperties().apply { id = touches[i].androidId; toolType = MotionEvent.TOOL_TYPE_FINGER }
        }
        val coords = Array(touches.size) { i ->
            MotionEvent.PointerCoords().apply { x = touches[i].x - offX; y = touches[i].y - offY; pressure = 1f; size = 1f }
        }
        val ev = MotionEvent.obtain(downTime, time, action, touches.size, props, coords, 0, 0, 1f, 1f, 0, 0,
            InputDevice.SOURCE_TOUCHSCREEN, 0)
        try { view.dispatchTouchEvent(ev) } finally { ev.recycle() }
    }
}
