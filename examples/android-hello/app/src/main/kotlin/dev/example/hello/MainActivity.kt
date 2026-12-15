package dev.example.hello

import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue

/** The group: what was spent, by whom, and the way to everything else. */
class MainActivity : ComponentActivity() {
    private lateinit var store: LedgerStore
    private var group by mutableStateOf(Group("", emptyList(), emptyList()))
    private var me by mutableStateOf<String?>(null)
    private var filter by mutableStateOf<String?>(null)

    /** Add an expense answers with its title once it is saved, or nothing when Back left it. */
    private val addExpense = registerForActivityResult(AddExpenseActivity.Contract()) { title ->
        if (title != null) {
            reload()
            Toast.makeText(this, getString(R.string.expense_added, title), Toast.LENGTH_SHORT).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = LedgerStore(this)
        reload()
        setContent {
            // The host: it owns the state and fills the screen's places with the stateless islands.
            val g = group
            GroupScreen(
                summary = { GroupSummary(groupName = g.name, members = g.members, expenses = g.expenses, me = me) },
                filter = { MemberFilter(members = g.members, selected = filter, onSelect = { filter = it }) },
                expenses = { ExpenseList(members = g.members, expenses = g.expenses, filter = filter) },
                actions = {
                    GroupActions(
                        onAddExpense = { addExpense.launch(Unit) },
                        onBalances = { startActivity(Intent(this, BalancesActivity::class.java)) },
                        onPeople = { startActivity(Intent(this, PeopleActivity::class.java)) },
                    )
                },
            )
        }
    }

    /** Balances and People change the group in the store: read it again when the group comes back. */
    override fun onResume() {
        super.onResume()
        reload()
    }

    private fun reload() {
        group = store.group
        me = store.me
        if (filter != null && group.members.none { it.id == filter }) filter = null
    }
}
