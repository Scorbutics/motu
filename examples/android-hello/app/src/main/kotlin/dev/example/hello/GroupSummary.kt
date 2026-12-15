package dev.example.hello

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

/**
 * Stateless: the group's name, how many people and how much was spent, and where [me] stands —
 * or a nudge to pick yourself when the app does not know who you are yet.
 */
@Composable
fun GroupSummary(
    groupName: String = "",
    members: List<Member> = emptyList(),
    expenses: List<Expense> = emptyList(),
    me: String? = null,
) {
    val spent = expenses.filter { it.kind == ExpenseKind.SPENT }.sumOf { it.cents }
    val mine = balances(members, expenses).firstOrNull { it.member == me }
    Card(Modifier.fillMaxWidth().padding(16.dp)) {
        Column(Modifier.padding(16.dp)) {
            Text(groupName, style = MaterialTheme.typography.titleLarge)
            Text(stringResource(R.string.group_line, pluralStringResource(R.plurals.people, members.size, members.size), money(spent)))
            val (text, color) = when {
                mine == null -> stringResource(R.string.who_are_you) to MaterialTheme.colorScheme.onSurfaceVariant
                mine.cents > 0 -> stringResource(R.string.you_are_owed, money(mine.cents)) to Owed
                mine.cents < 0 -> stringResource(R.string.you_owe, money(-mine.cents)) to Owes
                else -> stringResource(R.string.you_are_even) to MaterialTheme.colorScheme.onSurface
            }
            Text(text, color = color, style = MaterialTheme.typography.titleMedium, modifier = Modifier.padding(top = 8.dp))
        }
    }
}
