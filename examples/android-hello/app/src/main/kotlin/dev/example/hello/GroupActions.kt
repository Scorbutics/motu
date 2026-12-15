package dev.example.hello

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.PaddingValues
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.navigationBarsPadding
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

/** Stateless, outputs only: where the group screen leads. What each one opens is [MainActivity]'s. */
@Composable
fun GroupActions(onAddExpense: () -> Unit, onBalances: () -> Unit, onPeople: () -> Unit) {
    Row(
        Modifier.fillMaxWidth().navigationBarsPadding().padding(16.dp),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        val tight = PaddingValues(horizontal = 12.dp, vertical = 8.dp)
        Button(onClick = onAddExpense, contentPadding = tight) { Text(stringResource(R.string.add_expense), maxLines = 1) }
        Spacer(Modifier.weight(1f))
        OutlinedButton(onClick = onBalances, contentPadding = tight) { Text(stringResource(R.string.open_balances), maxLines = 1) }
        OutlinedButton(onClick = onPeople, contentPadding = tight) { Text(stringResource(R.string.open_people), maxLines = 1) }
    }
}
