package dev.motu.android

import androidx.test.core.app.ApplicationProvider
import dev.example.hello.LedgerStore
import dev.example.hello.balances
import dev.example.hello.settleUp
import dev.motu.lab.Refuse

/**
 * Settle's LAB: what motu can put the app into and read back — the app's own code and its own screens,
 * never a second copy of either. `tap`, `type`, `back`, `screen` and `toast` come from [AppLab] (the
 * renderer's, for every app); compiled only when motu starts the renderer with MOTU_LAB set.
 *
 * - `fresh {me?}`: a first launch, as after an install (the sample group, `res/raw/sample_group.json`);
 *   with `me`, the person holding the phone is that member — what People's "this is me" stores.
 * - facts: the group as the app's own functions read it.
 */
class MotuAppLab(host: LabHost) : AppLab(host, product = "settle") {
    private val store get() = LedgerStore(ApplicationProvider.getApplicationContext())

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
        lab.fact("me", "string?") { store.me }
        lab.fact("members", mapOf("list" to "string")) { store.group.members.map { it.name } }
        lab.fact("expenses", "int") { store.group.expenses.size }
        lab.fact("balances", "json") { store.group.let { g -> balances(g.members, g.expenses).associate { it.member to it.cents } } }
        lab.fact("transfers", mapOf("list" to mapOf("from" to "string", "to" to "string", "cents" to "int"))) {
            store.group.let { g -> settleUp(balances(g.members, g.expenses)).map { mapOf("from" to it.from, "to" to it.to, "cents" to it.cents) } }
        }
        lab.reset { _ -> launch(fresh = true) }
        listen()
    }
}
