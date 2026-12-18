package dev.motu.android

import dev.motu.lab.MotuLab
import dev.motu.lab.Refuse
import org.json.JSONObject

/**
 * What every Android app's lab starts from: the app driven as a person drives it, through the renderer's
 * NRP `app` actions — so navigation, results, toasts and the keyboard are the app's own, never a second
 * copy. Compiled into the renderer only when motu starts it with MOTU_LAB set (motu.gradle), beside the
 * JVM adapter; an app's `MotuAppLab` extends it and adds its own states and facts:
 *
 *     class MotuAppLab(host: LabHost) : AppLab(host, product = "settle") {
 *         init {
 *             lab.state("fresh") { _, _ -> launch(fresh = true) }
 *             lab.fact("expenses", "int") { store.group.expenses.size }
 *             listen()
 *         }
 *     }
 *
 * Declared here, for every app:
 * - `tap {text, role?, selected?, checked?, after?}`: a person's touch on the clickable node with that
 *   label or accessible name. When one label is on screen twice (a payer chip and a split checkbox both
 *   "Ana"), say WHICH as a person would see it: its role (`Checkbox`, `Button`…), its state (`selected`
 *   true/false, `checked` "on"/"off"), or the text it comes after in reading order (`after: "Paid by"`).
 *   Read from the screen's semantics as the renderer reports them; the first match in reading order wins.
 * - `type {text, into?}`: typed text into the focused field — or into the field labelled `into`, tapped
 *   first — then settled, so the next fact reads what the app made of it.
 * - `back`: the system's Back.
 * - `pick {file, with?}`: what a person does when the app asked for a file: in the "Open with" or share
 *   sheet, the picker app (`with`: its label, else the first), then the file at that path on this computer.
 *   The app gets it as from a phone's picker: a content:// Uri it reads through its ContentResolver.
 * - facts `screen` (the Activity on top) and `toast` (the last one shown).
 * - the state `open {fresh?}`: the app opened as a person opens it, on the data it has (a snapshot's, with
 *   the screen it was left on); `fresh` clears that data first, as after an install. A recipe (how a
 *   snapshot is REACHED from its parent, motu renderer reach) starts there.
 * A request the app cannot honour (no such node, nothing focused, the app not running) is refused with
 * the renderer's reason, never failed.
 */
abstract class AppLab(private val host: LabHost, product: String) : RendererLab {
    protected val lab = MotuLab(product = product)

    /** The Activity on top after the last request, as the renderer reported it. */
    protected var screen: String? = null
        private set

    /** The last toast the app showed since the last state was entered. */
    protected var toast: String? = null

    init {
        lab.action("tap", mapOf("text" to "string", "role" to "string?", "selected" to "bool?", "checked" to "string?", "after" to "string?")) { p, _ ->
            tap(p["text"] as String, role = p["role"] as String?, selected = p["selected"] as Boolean?, checked = p["checked"] as String?, after = p["after"] as String?)
        }
        lab.action("type", mapOf("text" to "string", "into" to "string?")) { p, _ -> type(p["text"] as String, p["into"] as String?) }
        lab.action("back") { _, _ -> app("back") }
        lab.action("pick", mapOf("file" to "string", "with" to "string?")) { p, _ -> pick(p["file"] as String, p["with"] as String?) }
        lab.state("open", mapOf("fresh" to "bool?")) { p, _ -> launch(fresh = p["fresh"] == true) }
        // Asked of the renderer: the app may have moved by other hands than the lab's (a page's finger).
        lab.fact("screen", "string?") { app("state"); screen }
        lab.fact("toast", "string?") { toast }
    }

    override fun request(line: String, reply: (String) -> Unit) = lab.submit(line, reply)

    /** Answers the app's request for a file (a picker, or a sheet that opens one) with [file] from this computer. */
    protected fun pick(file: String, with: String? = null) {
        val f = java.io.File(file)
        if (!f.isFile) throw Refuse("no file at $file on this computer", "file")
        var pending = app("state").optJSONObject("pending")
            ?: throw Refuse("nothing is asking the app for a file: tap what opens the picker first")
        if (pending.optString("kind") in setOf("share", "resolver")) {
            val targets = pending.optJSONArray("targets") ?: org.json.JSONArray()
            val all = (0 until targets.length()).map { targets.getJSONObject(it) }
            val target = all.firstOrNull { with == null || it.optString("label") == with || it.optString("id") == with }
                ?: throw Refuse("no app ${with?.let { "'$it' " } ?: ""}in the sheet (${all.joinToString { it.optString("label") }})", "with")
            app("answer", JSONObject().put("id", pending.getInt("id")).put("choice", target.getString("id")))
            pending = app("state").optJSONObject("pending") ?: throw Refuse("${target.optString("label")} opened no picker")
        }
        if (pending.optString("kind") != "pick") throw Refuse("the app is asking for ${pending.optString("kind")}, not a file")
        val data = java.util.Base64.getEncoder().encodeToString(f.readBytes())
        app("answer", JSONObject().put("id", pending.getInt("id")).put("choice", "pick")
            .put("files", org.json.JSONArray().put(JSONObject().put("name", f.name).put("data", data))))
    }

    /**
     * Waits for work the app does on its own threads (an import, a download) until [done] holds, the app
     * settled between looks so what those threads post to the main thread runs. Refused after [timeoutMs],
     * naming [what] was awaited.
     */
    protected fun waitFor(what: String, timeoutMs: Long = 120_000, done: () -> Boolean) {
        val until = System.currentTimeMillis() + timeoutMs
        while (true) {
            app("state")
            if (done()) return
            if (System.currentTimeMillis() > until) throw Refuse("$what: not after ${timeoutMs / 1000} s")
            Thread.sleep(100)
        }
    }

    /** What a person can tap on screen now — each clickable node's label — as the renderer's semantics report it. */
    protected fun labels(): List<String> {
        val nodes = app("state").optJSONObject("semantics")?.optJSONArray("nodes") ?: return emptyList()
        return (0 until nodes.length()).map { nodes.getJSONObject(it) }.filter { it.optBoolean("clickable") }.map { it.optString("text") }
    }

    /** Whether a clickable node labelled [text] is on screen now. */
    protected fun onScreen(text: String): Boolean = text in labels()

    /** Starts the app's launcher Activity; `fresh` clears its data first, as after an install. */
    protected fun launch(fresh: Boolean) {
        app("launch", JSONObject().put("fresh", fresh))
        if (fresh) toast = null
    }

    /**
     * Taps the clickable node labelled [text] — the one with this [role], [selected] or [checked] state, and
     * coming [after] that text in reading order, when given. With none given, the renderer picks by label.
     */
    protected fun tap(text: String, role: String? = null, selected: Boolean? = null, checked: String? = null, after: String? = null): JSONObject {
        if (role == null && selected == null && checked == null && after == null) return app("tap", JSONObject().put("text", text))
        val nodes = app("state").optJSONObject("semantics")?.optJSONArray("nodes")
            ?: throw Refuse("the renderer reported no semantics for this screen")
        // Reading order: top to bottom, then left to right (a node off screen has empty bounds: last).
        val all = (0 until nodes.length()).map { nodes.getJSONObject(it) }.sortedWith(compareBy({ readingY(it) }, { readingX(it) }))
        val from = if (after == null) 0 else all.indexOfFirst { it.optString("text") == after }.let {
            if (it < 0) throw Refuse("nothing reads \"$after\" on $screen", "after") else it + 1
        }
        fun stateOf(n: JSONObject, key: String): Any? = if (n.isNull(key)) null else n.get(key)
        val node = all.drop(from).firstOrNull { n ->
            n.optBoolean("clickable") && n.optString("text") == text &&
                (role == null || stateOf(n, "role") == role) &&
                (selected == null || stateOf(n, "selected") == selected) &&
                (checked == null || stateOf(n, "checked") == checked)
        } ?: throw Refuse("no clickable \"$text\"${listOfNotNull(role?.let { " role $it" }, selected?.let { " selected=$it" }, checked?.let { " checked=$it" }, after?.let { " after \"$it\"" }).joinToString("")} on $screen")
        return app("tap", JSONObject().put("node", node.getInt("id")))
    }

    private fun readingY(n: JSONObject) = n.optJSONArray("bounds")?.let { b -> if (b.optInt(2) == 0 && b.optInt(3) == 0) Int.MAX_VALUE else b.optInt(1) } ?: Int.MAX_VALUE
    private fun readingX(n: JSONObject) = n.optJSONArray("bounds")?.optInt(0) ?: 0

    /** Types [text] — into the field labelled [into], tapped first, or the focused one — and settles. */
    protected fun type(text: String, into: String? = null) {
        if (into != null) app("tap", JSONObject().put("text", into))
        host.call("text", JSONObject().put("text", text))
        app("state")
    }

    /**
     * An NRP `app` action. What it showed — the top Activity, a toast — is what [screen] and [toast]
     * report; the renderer's refusal becomes the lab's [Refuse].
     */
    protected fun app(action: String, params: JSONObject = JSONObject()): JSONObject {
        val r = host.call(action, params)
        if (r.has("activity")) screen = r.optString("activity").ifEmpty { null }.takeUnless { r.isNull("activity") }
        val happened = r.optJSONArray("happened")
        if (happened != null) for (i in 0 until happened.length()) {
            val e = happened.getJSONObject(i)
            if (e.optString("kind") == "toast") toast = e.optString("text").ifEmpty { null }
        }
        return r
    }

    /** Serves the lab: call once, at the end of the subclass's `init`, after its own declarations. */
    protected fun listen() = lab.listen()

    override fun frame() = lab.frame()

    private fun LabHost.call(action: String, params: JSONObject): JSONObject =
        try { app(action, params) } catch (e: LabRefused) { throw Refuse(e.message ?: "refused") }
}
