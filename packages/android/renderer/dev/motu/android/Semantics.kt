package dev.motu.android

import androidx.compose.ui.semantics.SemanticsActions
import androidx.compose.ui.semantics.SemanticsNode
import androidx.compose.ui.semantics.SemanticsProperties
import androidx.compose.ui.semantics.getOrNull
import androidx.compose.ui.state.ToggleableState
import org.json.JSONArray
import org.json.JSONObject

/**
 * A slot's merged semantics tree as TEXT (what agents and expectRender read) and as a node list with
 * bounds relative to the slot (what the lagoon overlays on the frame so a click lands on a node).
 */
object Semantics {
    fun describe(root: SemanticsNode): JSONObject {
        val lines = StringBuilder()
        val nodes = JSONArray()
        val origin = root.boundsInRoot
        fun walk(n: SemanticsNode, depth: Int) {
            val c = n.config
            val text = c.getOrNull(SemanticsProperties.Text)?.joinToString(" ") { it.text }
            val desc = c.getOrNull(SemanticsProperties.ContentDescription)?.joinToString(" ")
            val role = c.getOrNull(SemanticsProperties.Role)?.toString()
            val clickable = c.contains(SemanticsActions.OnClick)
            val disabled = c.contains(SemanticsProperties.Disabled)
            val selected = c.getOrNull(SemanticsProperties.Selected)
            val toggle = c.getOrNull(SemanticsProperties.ToggleableState)
            val shown = text != null || desc != null || clickable
            if (shown) {
                val label = listOfNotNull(text, desc?.let { "($it)" }).joinToString(" ")
                lines.append("  ".repeat(depth)).append(role ?: if (clickable) "Clickable" else "Text")
                    .append(" \"").append(label).append('"')
                    .append(if (clickable) " [click]" else "").append(if (disabled) " [disabled]" else "")
                    .append(if (selected == true) " [selected]" else "")
                    .append(if (toggle == ToggleableState.On) " [checked]" else "")
                    .append('\n')
                val b = n.boundsInRoot
                nodes.put(JSONObject().put("id", n.id).put("text", label).put("role", role ?: JSONObject.NULL)
                    .put("clickable", clickable).put("disabled", disabled)
                    .put("selected", selected ?: JSONObject.NULL)
                    .put("checked", when (toggle) { null -> JSONObject.NULL; ToggleableState.On -> "on"; ToggleableState.Off -> "off"; else -> "indeterminate" })
                    .put("bounds", JSONArray().put(b.left - origin.left).put(b.top - origin.top).put(b.width).put(b.height))
                    .apply { if (c.contains(SemanticsActions.SetText) && !disabled) put("editable", true) })
            }
            n.children.forEach { walk(it, if (shown) depth + 1 else depth) }
        }
        walk(root, 0)
        return JSONObject().put("text", lines.toString().trimEnd())
            .put("size", JSONArray().put(origin.width).put(origin.height)).put("nodes", nodes)
    }
}
