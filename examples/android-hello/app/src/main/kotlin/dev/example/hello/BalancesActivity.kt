package dev.example.hello

import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.LocalDate

/** Where everyone stands, and the payments that settle it: marking one paid records it in the group. */
class BalancesActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val store = LedgerStore(this)
        var group by mutableStateOf(store.group)
        val me = store.me
        setContent {
            val g = group
            BalancesScreen(
                balances = { BalanceList(members = g.members, expenses = g.expenses, me = me) },
                plan = {
                    SettlePlan(
                        members = g.members, expenses = g.expenses,
                        onSettle = { t ->
                            store.add(t.asRepayment(store.nextExpenseId(), LocalDate.now().toString()))
                            group = store.group
                            Toast.makeText(this, getString(R.string.recorded, g.members.nameOf(t.from), g.members.nameOf(t.to), money(t.cents)), Toast.LENGTH_SHORT).show()
                        },
                        onShare = {
                            val lines = settleUp(balances(g.members, g.expenses)).joinToString("\n") {
                                getString(R.string.plan_transfer, g.members.nameOf(it.from), g.members.nameOf(it.to), money(it.cents))
                            }
                            val send = Intent(Intent.ACTION_SEND).setType("text/plain")
                                .putExtra(Intent.EXTRA_TEXT, getString(R.string.share_plan_text, g.name, lines))
                            startActivity(Intent.createChooser(send, getString(R.string.share_plan_title)))
                        },
                    )
                },
            )
        }
    }
}
