package dev.motu.android

import androidx.test.core.app.ApplicationProvider
import android.content.Context
import dev.example.hello.GroupJson
import dev.example.hello.LedgerStore
import dev.example.hello.R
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
 * - `markPaid {from, to}`: Balances' "Mark paid" on the transfer from one member to another, found by the
 *   label the app gives that button (`mark_paid_label` over the members' names).
 * Members are named by their ids in the sample group, so a value the judge tries instead is another
 * member of the same group, never a name the app could not have.
 * - facts: the group as the app's own functions read it.
 */
class MotuAppLab(host: LabHost) : AppLab(host, product = "settle") {
    private val context get() = ApplicationProvider.getApplicationContext<Context>()
    private val store get() = LedgerStore(context)

    /** The sample group's member ids, read from the app's own file: what a fresh launch starts from. */
    private val members: List<String> = context.resources.openRawResource(R.raw.sample_group).bufferedReader()
        .use { GroupJson.read(it.readText()) }.members.map { it.id }

    init {
        lab.state("fresh", mapOf("me" to mapOf("optional" to members))) { p, _ ->
            launch(fresh = true)
            val me = p["me"] as String?
            if (me != null) {
                if (store.group.members.none { it.id == me }) throw Refuse("no member '$me' in the group", "me")
                store.me = me
                launch(fresh = false)
            }
            toast = null
        }
        lab.action("markPaid", mapOf("from" to members, "to" to members)) { p, _ ->
            val names = store.group.members.associate { it.id to it.name }
            tap(context.getString(R.string.mark_paid_label, names[p["from"]], names[p["to"]]))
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
