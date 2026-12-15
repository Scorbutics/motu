package dev.example.hello

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Card
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

/**
 * Stateless: what the expense being written will mean — who pays and what each person's part is,
 * to the cent — or, while it cannot be saved, what is still missing.
 */
@Composable
fun SplitPreview(members: List<Member> = emptyList(), draft: Draft = Draft()) {
    Card(Modifier.fillMaxWidth().padding(horizontal = 16.dp, vertical = 8.dp)) {
        Column(Modifier.padding(16.dp)) {
            val missing = problems(draft, members)
            if (missing.isNotEmpty()) {
                for (p in missing) Text("• " + stringResource(problemText(p)), color = MaterialTheme.colorScheme.onSurfaceVariant)
                return@Column
            }
            val expense = draft.toExpense(id = "draft", day = "", members = members)
            Text(stringResource(R.string.preview_paid, members.nameOf(expense.paidBy), money(expense.cents)), style = MaterialTheme.typography.titleMedium)
            for ((who, part) in sharesOf(expense)) {
                val line = if (who == expense.paidBy) R.string.preview_own_part else R.string.preview_owes
                Text(stringResource(line, members.nameOf(who), money(part)))
            }
        }
    }
}

private fun problemText(p: Problem): Int = when (p) {
    Problem.NO_TITLE -> R.string.problem_no_title
    Problem.NO_AMOUNT -> R.string.problem_no_amount
    Problem.BAD_AMOUNT -> R.string.problem_bad_amount
    Problem.NO_PAYER -> R.string.problem_no_payer
    Problem.NO_SHARES -> R.string.problem_no_shares
}
