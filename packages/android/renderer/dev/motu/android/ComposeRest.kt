package dev.motu.android

import java.lang.reflect.Modifier

/**
 * Is Compose ON ITS WAY somewhere, or at rest? Its frame clock having awaiters is not enough to tell: every open
 * `Popup` (a drop-down menu, a text selection's handles and toolbar) asks for each next frame as long as it is
 * open, only to see whether the window under it moved. Counted as an animation, nothing with a popup open ever
 * came to rest: the settled picture was refused and the page said "endless animation".
 *
 * Read from Compose's own objects by reflection (no API says who waits). What is not recognised counts as an
 * animation, as before.
 */
object ComposeRest {
    /** Whether [clock] (the rule's TestMonotonicFrameClock) has anything waiting for its next frame but popups' watch. */
    fun moving(clock: Any): Boolean {
        if (clock.javaClass.getMethod("getHasAwaiters").invoke(clock) != true) return false
        return try {
            val waiting = (field(clock, "awaiters") as? Collection<*>)?.toList()
            waiting.isNullOrEmpty() || waiting.any { it == null || !watchesOnly(it) }
        } catch (e: Exception) { true }
    }

    /** [awaiter] is a Recomposer with nothing to recompose, whose own awaiters are all popups' position watch. */
    private fun watchesOnly(awaiter: Any): Boolean {
        val recomposer = find(awaiter, 4) { it.javaClass.name == "androidx.compose.runtime.Recomposer" }.firstOrNull() ?: return false
        if (size(field(recomposer, "compositionInvalidations")) != 0 || size(field(recomposer, "snapshotInvalidations")) != 0) return false
        val frames = field(recomposer, "broadcastFrameClock") ?: return false
        val own = find(frames, 5) { it.javaClass.name.startsWith("androidx.compose.runtime.BroadcastFrameClock\$FrameAwaiter") }
        return own.isNotEmpty() && own.all { a ->
            field(a, "onFrame")?.javaClass?.name?.startsWith("androidx.compose.ui.window.AndroidPopup_androidKt\$Popup\$") == true
        }
    }

    private fun size(o: Any?): Int = when (o) {
        null -> 0
        is Collection<*> -> o.size
        else -> (field(o, "size") ?: field(o, "_size")) as? Int ?: -1
    }

    /** The objects within [depth] fields of [root] that match; a match is not looked into. */
    private fun find(root: Any, depth: Int, match: (Any) -> Boolean): List<Any> {
        val seen = java.util.Collections.newSetFromMap(java.util.IdentityHashMap<Any, Boolean>())
        val found = ArrayList<Any>()
        var level = listOf(root)
        repeat(depth + 1) {
            val next = ArrayList<Any>()
            for (o in level) {
                if (!seen.add(o)) continue
                if (match(o)) { found += o; continue }
                if (o is Array<*>) { o.forEach { if (it != null) next += it }; continue }
                if (o is Collection<*>) { o.forEach { if (it != null) next += it }; continue }
                val n = o.javaClass.name
                // Compose's own objects only: a coroutine leads to every other one, through its job.
                if (!n.startsWith("androidx.compose.") && !n.startsWith("androidx.collection.")) continue
                fields(o.javaClass) { f -> if (!f.type.isPrimitive) f.get(o)?.let { next += it } }
            }
            level = next
        }
        return found
    }

    private inline fun fields(from: Class<*>, each: (java.lang.reflect.Field) -> Unit) {
        var c: Class<*>? = from
        while (c != null && !c.name.startsWith("java.")) { // the JDK's own fields are closed to us
            for (f in c.declaredFields) if (!Modifier.isStatic(f.modifiers)) { f.isAccessible = true; each(f) }
            c = c.superclass
        }
    }

    private fun field(o: Any, name: String): Any? { fields(o.javaClass) { if (it.name == name) return it.get(o) }; return null }
}
