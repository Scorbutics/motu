package dev.motu.android

import android.graphics.Rect
import android.view.View
import android.view.ViewGroup
import android.view.accessibility.AccessibilityNodeInfo
import org.json.JSONArray
import org.json.JSONObject
import java.util.WeakHashMap

/**
 * A VIEWS window's semantics — an app (or an island) with no Compose in it — in the same shape as
 * [Semantics]: text lines for agents, nodes with bounds for the page to overlay and a click to land on.
 *
 * Read from the accessibility tree every View already exposes (`createAccessibilityNodeInfo`), what
 * TalkBack reads: a ListView row is clickable there because the ListView says so, a CheckBox is checked,
 * an EditText's hint stands in for its empty text. A clickable node with no words of its own takes its
 * descendants' (the row reads as its lines, as a screen reader says it) and is not walked further, as
 * Compose merges a clickable's descendants.
 *
 * Node ids are stable while the View lives, so a page holding an id still names the same node after the
 * next reply; they never collide with a Compose window's (those are small; these start high).
 */
object ViewSemantics {
    private val ids = WeakHashMap<View, Int>()
    private var next = 1_000_000

    private fun idOf(v: View): Int = ids.getOrPut(v) { next++ }

    /** The node a page names by id, if it is still on screen. */
    fun viewOf(root: View, id: Int): View? {
        var found: View? = null
        walkViews(root) { v -> if (ids[v] == id) { found = v; false } else true }
        return found
    }

    /** The clickable node whose label is [text] (a flow's `click`), on screen. */
    fun clickableByText(root: View, text: String): View? {
        var found: View? = null
        visit(root) { v, info, label ->
            // Only what a person can see: a button scrolled out of view is not under any finger.
            if (found == null && (info.isClickable || info.isCheckable || itemClickable(v)) && label == text && info.isVisibleToUser) found = v
        }
        return found
    }

    fun describe(root: View): JSONObject {
        val lines = StringBuilder()
        val nodes = JSONArray()
        val origin = IntArray(2).also { root.getLocationInWindow(it) }
        fun walk(v: View, depth: Int) {
            if (!v.isShown) return
            val info = v.createAccessibilityNodeInfo()
            try {
                val own = ownLabel(info)
                val clickable = info.isClickable || itemClickable(v) || info.isLongClickable && own != null
                val merged = clickable && own == null && v is ViewGroup
                val label = own ?: if (merged) descendantsText(v).ifEmpty { null } else null
                val role = roleOf(v, info)
                val shown = label != null || clickable
                if (shown && info.isVisibleToUser) {
                    val b = Rect().also { info.getBoundsInScreen(it) }
                    val checked = if (info.isCheckable) (if (info.isChecked) "on" else "off") else null
                    lines.append("  ".repeat(depth)).append(role ?: if (clickable) "Clickable" else "Text")
                        .append(" \"").append(label ?: "").append('"')
                        .append(if (clickable) " [click]" else "").append(if (!info.isEnabled) " [disabled]" else "")
                        .append(if (info.isSelected) " [selected]" else "")
                        .append(if (checked == "on") " [checked]" else "")
                        .append('\n')
                    nodes.put(JSONObject().put("id", idOf(v)).put("text", label ?: "").put("role", role ?: JSONObject.NULL)
                        .put("clickable", clickable || info.isCheckable).put("disabled", !info.isEnabled)
                        .put("selected", if (info.isSelected) true else JSONObject.NULL)
                        .put("checked", checked ?: JSONObject.NULL)
                        .put("bounds", JSONArray().put(b.left - origin[0]).put(b.top - origin[1]).put(b.width()).put(b.height())))
                }
                if (merged) return
                if (v is ViewGroup) for (i in 0 until v.childCount) walk(v.getChildAt(i), if (shown) depth + 1 else depth)
            } finally {
                @Suppress("DEPRECATION") info.recycle()
            }
        }
        walk(root, 0)
        return JSONObject().put("text", lines.toString().trimEnd())
            .put("size", JSONArray().put(root.width).put(root.height)).put("nodes", nodes)
    }

    /**
     * A row of a list whose items answer a click (a ListView with an OnItemClickListener): clickable, as
     * AbsListView reports it to an accessibility service — which it only does while one is running.
     */
    private fun itemClickable(v: View): Boolean {
        val list = v.parent as? android.widget.AdapterView<*> ?: return false
        return list.isEnabled && list.onItemClickListener != null
    }

    /** What the node says of itself: its text (an empty field's hint), else its content description. */
    private fun ownLabel(info: AccessibilityNodeInfo): String? {
        val text = info.text?.toString()?.takeIf { it.isNotBlank() }
            ?: if (info.isEditable) info.hintText?.toString()?.takeIf { it.isNotBlank() } else null
        val desc = info.contentDescription?.toString()?.takeIf { it.isNotBlank() }
        return when {
            text != null && desc != null && desc != text -> "$text ($desc)"
            else -> text ?: desc
        }
    }

    private fun descendantsText(group: ViewGroup): String {
        val parts = ArrayList<String>()
        fun collect(v: View) {
            if (!v.isShown) return
            val info = v.createAccessibilityNodeInfo()
            try { ownLabel(info)?.let(parts::add) } finally { @Suppress("DEPRECATION") info.recycle() }
            if (v is ViewGroup) for (i in 0 until v.childCount) collect(v.getChildAt(i))
        }
        for (i in 0 until group.childCount) collect(group.getChildAt(i))
        return parts.joinToString(" ")
    }

    /** The role a Compose node would carry, from the accessibility class name the View reports. */
    private fun roleOf(v: View, info: AccessibilityNodeInfo): String? {
        val cls = info.className?.toString() ?: v.javaClass.name
        return when {
            cls.endsWith("RadioButton") -> "RadioButton"
            cls.endsWith("CheckBox") -> "Checkbox"
            cls.endsWith("Switch") || cls.endsWith("ToggleButton") -> "Switch"
            cls.endsWith("Button") || cls.endsWith("ImageButton") -> "Button"
            cls.endsWith("Spinner") -> "DropdownList"
            info.isEditable -> "TextField"
            cls.endsWith("ImageView") && info.contentDescription != null -> "Image"
            else -> null
        }
    }

    private fun visit(root: View, fn: (View, AccessibilityNodeInfo, String?) -> Unit) {
        walkViews(root) { v ->
            val info = v.createAccessibilityNodeInfo()
            try {
                val own = ownLabel(info)
                val label = own ?: if ((info.isClickable || itemClickable(v)) && v is ViewGroup) descendantsText(v).ifEmpty { null } else null
                fn(v, info, label)
            } finally { @Suppress("DEPRECATION") info.recycle() }
            true
        }
    }

    /** Every shown View, depth first; [fn] returns false to stop. */
    private fun walkViews(root: View, fn: (View) -> Boolean): Boolean {
        if (!root.isShown) return true
        if (!fn(root)) return false
        if (root is ViewGroup) for (i in 0 until root.childCount) if (!walkViews(root.getChildAt(i), fn)) return false
        return true
    }

    /** The centre of a View in its window, in px: where a tap on it lands. */
    fun centreInWindow(v: View): Pair<Float, Float> {
        val at = IntArray(2).also { v.getLocationInWindow(it) }
        return (at[0] + v.width / 2f) to (at[1] + v.height / 2f)
    }
}
