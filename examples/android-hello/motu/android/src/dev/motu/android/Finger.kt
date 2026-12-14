package dev.motu.android

import android.os.SystemClock
import android.view.InputDevice
import android.view.MotionEvent
import android.view.View
import org.json.JSONObject

/**
 * One finger on the window the device shows (NRP `pointer`): the page's pointer events, as the
 * touchscreen's `MotionEvent`s — DOWN, MOVE…, UP or CANCEL — dispatched to the window's root view.
 *
 * Nothing here knows what is under the finger. A press, a click, a drag that slides off a button and
 * cancels it, a scroll and the fling after it are the app's own handling of the stream (Compose's touch
 * slop, its velocity tracker, its clickable). Coordinates are window px.
 *
 * TIME is the finger's own. A message may carry `t`, when the page saw the event (ms, any clock): the
 * stream is then laid on the sandbox's clock from the DOWN, with the gaps the person made. Stamped with
 * the sandbox's clock alone, the moves of a flick would arrive at nearly the same instant and the up
 * after whatever a tick advanced, and the velocity tracker (which takes a pointer still for 40 ms as
 * stopped) would see no fling.
 */
class Finger {
    private var downTime = -1L
    private var lastX = 0f
    private var lastY = 0f
    private var target: View? = null
    private var pageT0 = 0.0     // the page's time of the DOWN
    private var lastTime = 0L    // the last event's time (sandbox ms): the stream never goes back

    /** True between a DOWN and its UP or CANCEL. */
    val held: Boolean get() = downTime >= 0

    /** Applies `{phase: down | move | up | cancel, x?, y?}` to [view]. Returns the phase applied. */
    fun apply(view: View, m: JSONObject): String {
        val phase = m.optString("phase")
        val x = if (m.has("x")) m.getDouble("x").toFloat() else lastX
        val y = if (m.has("y")) m.getDouble("y").toFloat() else lastY
        when (phase) {
            "down" -> {
                // A down while one is held: the page lost the last up (the pointer left the tab). The
                // old gesture is cancelled, as a device does when a touch stream breaks.
                if (held) send(MotionEvent.ACTION_CANCEL, lastX, lastY, lastTime)
                if (!m.has("x") || !m.has("y")) throw Contradicted("pointer down needs x and y (window px)")
                downTime = SystemClock.uptimeMillis()
                lastTime = downTime
                pageT0 = m.optDouble("t", Double.NaN)
                target = view
                send(MotionEvent.ACTION_DOWN, x, y, downTime)
            }
            "move" -> { requireHeld(phase); send(MotionEvent.ACTION_MOVE, x, y, timeOf(m)) }
            "up" -> { requireHeld(phase); send(MotionEvent.ACTION_UP, x, y, timeOf(m)); release() }
            "cancel" -> { if (held) send(MotionEvent.ACTION_CANCEL, x, y, timeOf(m)); release() }
            else -> throw Contradicted("pointer phase '$phase': one of down, move, up, cancel")
        }
        return phase
    }

    /** Lifts the finger without a gesture (the window it was on went away). */
    fun drop() {
        if (held) runCatching { send(MotionEvent.ACTION_CANCEL, lastX, lastY, lastTime) }
        release()
    }

    private fun requireHeld(phase: String) {
        if (!held) throw Contradicted("pointer $phase: no finger is down (send down first)")
    }

    private fun release() {
        downTime = -1L
        target = null
    }

    /** The event's time on the sandbox's clock: the page's gap since the DOWN, else the clock now. */
    private fun timeOf(m: JSONObject): Long {
        val t = m.optDouble("t", Double.NaN)
        val at = if (t.isNaN() || pageT0.isNaN()) SystemClock.uptimeMillis() else downTime + Math.round(t - pageT0)
        return maxOf(at, lastTime)
    }

    private fun send(action: Int, x: Float, y: Float, time: Long) {
        val view = target ?: return
        lastX = x
        lastY = y
        lastTime = time
        val ev = MotionEvent.obtain(downTime, time, action, x, y, 0)
        ev.source = InputDevice.SOURCE_TOUCHSCREEN
        try { view.dispatchTouchEvent(ev) } finally { ev.recycle() }
    }
}
