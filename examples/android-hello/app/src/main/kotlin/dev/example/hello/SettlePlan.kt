package dev.example.hello

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.material3.TextButton
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

/**
 * Stateless: the fewest payments that settle the group ([settleUp]). Each can be marked paid
 * ([onSettle] with that transfer), and the whole plan shared ([onShare]); both are [BalancesActivity]'s.
 */
@Composable
fun SettlePlan(members: List<Member> = emptyList(), expenses: List<Expense> = emptyList(), onSettle: (Transfer) -> Unit, onShare: () -> Unit) {
    val plan = settleUp(balances(members, expenses))
    Column(Modifier.padding(vertical = 8.dp)) {
        Text(stringResource(R.string.plan_title), Modifier.padding(horizontal = 16.dp), style = MaterialTheme.typography.titleMedium)
        if (plan.isEmpty()) {
            Text(stringResource(R.string.plan_done), Modifier.padding(16.dp))
            return@Column
        }
        for (t in plan) {
            val from = members.nameOf(t.from)
            val to = members.nameOf(t.to)
            val label = stringResource(R.string.mark_paid_label, from, to)
            ListItem(
                headlineContent = { Text(stringResource(R.string.plan_transfer, from, to, money(t.cents))) },
                trailingContent = {
                    TextButton(onClick = { onSettle(t) }, modifier = Modifier.semantics { contentDescription = label }) {
                        Text(stringResource(R.string.mark_paid))
                    }
                },
            )
        }
        OutlinedButton(onClick = onShare, modifier = Modifier.padding(16.dp)) { Text(stringResource(R.string.share_plan)) }
    }
}
