package dev.motu.android

import androidx.test.core.app.ApplicationProvider
import dev.example.hello.LedgerStore
import dev.example.hello.balances
import dev.example.hello.settleUp
import dev.motu.lab.MotuLab
import dev.motu.lab.Refuse
import org.json.JSONObject

/**
 * Settle's LAB: what motu can put the app into, make it do, and read back — the app's own code and its
 * own screens, never a second copy of either. Compiled into the renderer only when motu starts it with
 * MOTU_LAB set (motu.gradle); see Lab.kt.
 *
 * - `fresh {me?}`: a first launch, as after an install (the sample group, `res/raw/sample_group.json`);
 *   with `me`, the person holding the phone is that member — what People's "this is me" stores.
 * - `tap {text}`, `back`: a person's touch on what the app shows, and the system's Back — through the
 *   renderer's NRP `app`, so navigation, results and toasts are the app's.
 * - facts: the screen on top, the last toast, and the group as the app's own functions read it.
 */
class MotuAppLab(private val host: LabHost) : RendererLab {
    private val lab = MotuLab(product = "settle")
    private val store get() = LedgerStore(ApplicationProvider.getApplicationContext())
    private var top: String? = null
    private var toast: String? = null

    init {
        lab.state("fresh", mapOf("me" to "string?")) { p, _ ->
            launch(fresh = true)
            val me = p["me"] as String?
            if (me != null) {
                if (store.group.members.none { it.id == me }) throw Refuse("no member '$me' in the group", "me")
                store.me = me
                launch(fresh = false)
            }
            toast = null
        }
        lab.action("tap", mapOf("text" to "string")) { p, _ -> app("tap", JSONObject().put("text", p["text"])) }
        lab.action("back") { _, _ -> app("back") }
        lab.fact("screen", "string?") { top }
        lab.fact("toast", "string?") { toast }
        lab.fact("me", "string?") { store.me }
        lab.fact("members", mapOf("list" to "string")) { store.group.members.map { it.name } }
        lab.fact("expenses", "int") { store.group.expenses.size }
        lab.fact("balances", "json") { store.group.let { g -> balances(g.members, g.expenses).associate { it.member to it.cents } } }
        lab.fact("transfers", mapOf("list" to mapOf("from" to "string", "to" to "string", "cents" to "int"))) {
            store.group.let { g -> settleUp(balances(g.members, g.expenses)).map { mapOf("from" to it.from, "to" to it.to, "cents" to it.cents) } }
        }
        lab.reset { _ -> launch(fresh = true); toast = null }
        lab.listen()
    }

    private fun launch(fresh: Boolean) = app("launch", JSONObject().put("fresh", fresh))

    /** An NRP `app` action; what it showed (the top Activity, a toast) is what the facts report. */
    private fun app(action: String, params: JSONObject = JSONObject()) {
        val r = try { host.app(action, params) } catch (e: LabRefused) { throw Refuse(e.message ?: "refused") }
        top = r.optString("activity").ifEmpty { null }
        val happened = r.optJSONArray("happened")
        if (happened != null) for (i in 0 until happened.length()) {
            val e = happened.getJSONObject(i)
            if (e.optString("kind") == "toast") toast = e.optString("text").ifEmpty { null }
        }
    }

    override fun frame() = lab.frame()
}
