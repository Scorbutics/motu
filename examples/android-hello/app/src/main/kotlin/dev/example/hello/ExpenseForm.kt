package dev.example.hello

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.foundation.selection.toggleable
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.material3.Button
import androidx.compose.material3.Checkbox
import androidx.compose.material3.FilterChip
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp

/**
 * Stateless: the expense being written ([draft]) and every change to it through [onDraft]. Save is
 * enabled once [problems] has nothing left to say; what saving does is [AddExpenseActivity]'s.
 */
@Composable
fun ExpenseForm(members: List<Member> = emptyList(), draft: Draft = Draft(), onDraft: (Draft) -> Unit, onSave: () -> Unit) {
    Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
        OutlinedTextField(
            value = draft.title, onValueChange = { onDraft(draft.copy(title = it)) },
            label = { Text(stringResource(R.string.field_title)) }, singleLine = true, modifier = Modifier.fillMaxWidth(),
        )
        OutlinedTextField(
            value = draft.amount, onValueChange = { onDraft(draft.copy(amount = it)) },
            label = { Text(stringResource(R.string.field_amount)) }, singleLine = true, modifier = Modifier.fillMaxWidth(),
            keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Decimal),
        )
        Text(stringResource(R.string.field_paid_by), style = MaterialTheme.typography.labelLarge)
        Row(Modifier.horizontalScroll(rememberScrollState()).selectableGroup(), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
            for (m in members) {
                FilterChip(selected = draft.paidBy == m.id, onClick = { onDraft(draft.copy(paidBy = m.id)) }, label = { Text(m.name) })
            }
        }
        Text(stringResource(R.string.field_shares), style = MaterialTheme.typography.labelLarge)
        Column {
            for (m in members) {
                val on = m.id in draft.shares
                Row(
                    Modifier.fillMaxWidth().toggleable(value = on, role = Role.Checkbox, onValueChange = {
                        onDraft(draft.copy(shares = if (on) draft.shares - m.id else draft.shares + m.id))
                    }).padding(vertical = 2.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    Checkbox(checked = on, onCheckedChange = null)
                    Text(m.name, Modifier.padding(start = 8.dp))
                }
            }
        }
        Button(onClick = onSave, enabled = problems(draft, members).isEmpty()) { Text(stringResource(R.string.save)) }
    }
}
