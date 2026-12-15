package dev.example.hello

import androidx.compose.foundation.layout.Column
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.text.font.FontWeight

/** Stateless: each member's balance from the group's expenses, in the group's order; [me] is marked. */
@Composable
fun BalanceList(members: List<Member> = emptyList(), expenses: List<Expense> = emptyList(), me: String? = null) {
    Column {
        for (b in balances(members, expenses)) {
            val name = members.nameOf(b.member).let { if (b.member == me) stringResource(R.string.you_suffix, it) else it }
            val (text, color) = when {
                b.cents > 0 -> stringResource(R.string.balance_owed, name, money(b.cents)) to Owed
                b.cents < 0 -> stringResource(R.string.balance_owes, name, money(-b.cents)) to Owes
                else -> stringResource(R.string.balance_even, name) to MaterialTheme.colorScheme.onSurface
            }
            ListItem(headlineContent = {
                Text(text, color = color, fontWeight = if (b.member == me) FontWeight.Bold else null)
            })
        }
    }
}
