package dev.motu.android

import android.content.Context
import android.os.SystemClock
import android.view.InputDevice
import android.view.KeyCharacterMap
import android.view.KeyEvent
import android.view.View
import android.view.inputmethod.EditorInfo
import android.view.inputmethod.InputConnection
import android.view.inputmethod.InputMethodManager
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.robolectric.Shadows.shadowOf

/**
 * The page's keyboard, on the window the device shows (NRP `key` / `text`), through the two channels a
 * device has — nothing here edits any text:
 *
 *  - TEXT goes through the focused view's `InputConnection`, the channel a soft keyboard (an IME) uses:
 *    `commitText`, or `setComposingText` while the page composes (accents, CJK input methods). What
 *    the app's text field does with it is the field's own.
 *  - KEYS — Backspace, Enter, Tab, arrows, Escape, and anything with Ctrl/Alt/Meta — are real
 *    `KeyEvent`s (down then up) dispatched to the window, as a hardware keyboard sends them.
 *
 * [wanted] is whether the app asked for a keyboard: a focused text field calls
 * `InputMethodManager.showSoftInput`, which the sandbox records. The page shows (focuses) its own
 * keyboard input only then — on a phone, that brings up the phone's keyboard.
 */
class Keyboard(private val frame: () -> Unit) {
    /** A key or text reached the app since its last frame. */
    private var sinceFrame = false

    private var connection: InputConnection? = null
    private var connectedTo: View? = null

    /**
     * Before a key or text: if another already reached the app since its last frame, the app draws a
     * frame first. On a device a frame always comes between two keystrokes (a person types far slower
     * than 60 Hz); here the page's keys arrive back to back, and a text field reads its keys against
     * the value of its last composition — Ctrl+A then Backspace within one frame deleted one
     * character, because the selection Ctrl+A made only reaches the field on the next frame.
     */
    fun catchUp() {
        if (sinceFrame) frame()
        sinceFrame = true
    }

    /** The app drew a frame (a tick): what came before it has been taken in. */
    fun framed() { sinceFrame = false }

    /** `{key: <DOM KeyboardEvent.code>, ctrl?, alt?, shift?, meta?}`: one key pressed and released. */
    fun key(window: View, m: JSONObject) {
        val code = m.optString("key")
        val keyCode = KEYS[code] ?: throw Contradicted("key '$code' has no Android key code here")
        var meta = 0
        if (m.optBoolean("shift")) meta = meta or KeyEvent.META_SHIFT_ON or KeyEvent.META_SHIFT_LEFT_ON
        if (m.optBoolean("ctrl")) meta = meta or KeyEvent.META_CTRL_ON or KeyEvent.META_CTRL_LEFT_ON
        if (m.optBoolean("alt")) meta = meta or KeyEvent.META_ALT_ON or KeyEvent.META_ALT_LEFT_ON
        if (m.optBoolean("meta")) meta = meta or KeyEvent.META_META_ON or KeyEvent.META_META_LEFT_ON
        val now = SystemClock.uptimeMillis()
        for (action in intArrayOf(KeyEvent.ACTION_DOWN, KeyEvent.ACTION_UP)) {
            val ev = KeyEvent(now, now, action, keyCode, 0, meta, KeyCharacterMap.VIRTUAL_KEYBOARD, 0,
                KeyEvent.FLAG_FROM_SYSTEM, InputDevice.SOURCE_KEYBOARD)
            window.dispatchKeyEvent(ev)
        }
    }

    /** `{text, composing?}`: text the page's input produced — committed, or still being composed. */
    fun text(window: View, m: JSONObject) {
        val text = m.optString("text")
        val composing = m.optBoolean("composing", false)
        fun send(ic: InputConnection) = if (composing) ic.setComposingText(text, 1) else ic.commitText(text, 1)
        val ic = connection(window) ?: throw Contradicted("no text field has focus: nothing takes typed text")
        // Compose hosts EVERY field in one view: moving to another field ends the first one's input
        // session, and its connection — still the same view's — refuses the text. Open the new one.
        if (!send(ic)) {
            connection = null
            val fresh = connection(window) ?: throw Contradicted("no text field has focus: nothing takes typed text")
            if (!send(fresh)) throw Contradicted("the focused field refused the text")
        }
    }

    /**
     * Did the app ask for a keyboard? A View text field calls `showSoftInput`, which the sandbox records;
     * Compose on API 30+ asks through the window's insets controller instead, which it does not — so
     * also ask the focused view what an IME asks it: is it editing text (`onCheckIsTextEditor`, true
     * for a Compose host while a text field holds an input session)?
     *
     * What the sandbox records is one flag for the whole process, down only when the app says so. A device
     * also takes the keyboard away by itself, when the window or the field it was up for goes: done here,
     * or a field used once left it up on every later screen.
     */
    fun wanted(base: View): Boolean = runCatching {
        val window = Windows.focused(base)
        val editing = window.findFocus()?.onCheckIsTextEditor() == true
        if (!shadowOf(manager(window.context)).isSoftInputVisible) {
            upFor = null
            return@runCatching editing
        }
        val before = upFor
        if (editing || before == null) {
            // Asked with no field at all is an app's own keyboard use (a game, on its whole window).
            upFor = Up(window, editing)
            return@runCatching true
        }
        if (before.window === window && !before.field) return@runCatching true
        hide(window)
        false
    }.getOrDefault(false)

    /** Takes the keyboard down: its window or field is gone, or ([window] null) the app starts — a snapshot keeps the flag. */
    fun hide(window: View?) {
        upFor = null
        val imm = manager(window?.context ?: ApplicationProvider.getApplicationContext())
        if (shadowOf(imm).isSoftInputVisible) imm.hideSoftInputFromWindow(window?.windowToken, 0)
    }

    private fun manager(context: Context) = context.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager

    /** What the keyboard is up for: a window, and whether a text field in it had the focus. */
    private class Up(val window: View, val field: Boolean)
    private var upFor: Up? = null

    /**
     * The focused view's InputConnection, as an IME gets it: created when the focus moves to a new view,
     * reused while it stays (a text field's session keeps its state in it).
     */
    private fun connection(window: View): InputConnection? {
        val focused = window.findFocus() ?: return null.also { connection = null; connectedTo = null }
        if (focused !== connectedTo || connection == null) {
            connection = focused.onCreateInputConnection(EditorInfo())
            connectedTo = focused
        }
        return connection
    }

    private companion object {
        /** DOM `KeyboardEvent.code` → Android key code, for the keys that are not text. */
        val KEYS: Map<String, Int> = buildMap {
            put("Backspace", KeyEvent.KEYCODE_DEL); put("Delete", KeyEvent.KEYCODE_FORWARD_DEL)
            put("Enter", KeyEvent.KEYCODE_ENTER); put("NumpadEnter", KeyEvent.KEYCODE_NUMPAD_ENTER)
            put("Tab", KeyEvent.KEYCODE_TAB); put("Escape", KeyEvent.KEYCODE_ESCAPE); put("Space", KeyEvent.KEYCODE_SPACE)
            put("ArrowLeft", KeyEvent.KEYCODE_DPAD_LEFT); put("ArrowRight", KeyEvent.KEYCODE_DPAD_RIGHT)
            put("ArrowUp", KeyEvent.KEYCODE_DPAD_UP); put("ArrowDown", KeyEvent.KEYCODE_DPAD_DOWN)
            put("Home", KeyEvent.KEYCODE_MOVE_HOME); put("End", KeyEvent.KEYCODE_MOVE_END)
            put("PageUp", KeyEvent.KEYCODE_PAGE_UP); put("PageDown", KeyEvent.KEYCODE_PAGE_DOWN)
            for (c in 'A'..'Z') put("Key$c", KeyEvent.KEYCODE_A + (c - 'A'))
            for (d in 0..9) put("Digit$d", KeyEvent.KEYCODE_0 + d)
        }
    }
}
