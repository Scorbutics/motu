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
 * - `tap {text}`: a person's touch on the clickable node with that label or accessible name.
 * - `type {text, into?}`: typed text into the focused field — or into the field labelled `into`, tapped
 *   first — then settled, so the next fact reads what the app made of it.
 * - `back`: the system's Back.
 * - facts `screen` (the Activity on top) and `toast` (the last one shown).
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
        lab.action("tap", mapOf("text" to "string")) { p, _ -> app("tap", JSONObject().put("text", p["text"])) }
        lab.action("type", mapOf("text" to "string", "into" to "string?")) { p, _ -> type(p["text"] as String, p["into"] as String?) }
        lab.action("back") { _, _ -> app("back") }
        lab.fact("screen", "string?") { screen }
        lab.fact("toast", "string?") { toast }
    }

    /** Starts the app's launcher Activity; `fresh` clears its data first, as after an install. */
    protected fun launch(fresh: Boolean) {
        app("launch", JSONObject().put("fresh", fresh))
        if (fresh) toast = null
    }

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
