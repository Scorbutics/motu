package dev.example.hello

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.ListItem
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp
import java.time.LocalDate
import java.time.format.DateTimeFormatter
import java.util.Locale

/**
 * Stateless: the group's expenses, newest first, grouped by day. With a [filter] (a member id) only
 * the ones that person paid or has a part in, each with what their part was.
 */
@Composable
fun ExpenseList(members: List<Member> = emptyList(), expenses: List<Expense> = emptyList(), filter: String? = null) {
    val shown = expenses
        .filter { filter == null || it.paidBy == filter || filter in it.shares }
        .withIndex().sortedWith(compareByDescending<IndexedValue<Expense>> { it.value.day }.thenByDescending { it.index })
        .map { it.value }
    if (shown.isEmpty()) {
        val text = if (filter == null) stringResource(R.string.no_expenses)
        else stringResource(R.string.no_expenses_for, members.nameOf(filter))
        Text(text, Modifier.padding(24.dp), color = MaterialTheme.colorScheme.onSurfaceVariant)
        return
    }
    Column {
        for ((day, onDay) in shown.groupBy { it.day }) {
            Text(dayLabel(day), Modifier.padding(start = 16.dp, top = 12.dp, bottom = 4.dp),
                style = MaterialTheme.typography.labelLarge, color = MaterialTheme.colorScheme.primary)
            for (e in onDay) {
                ExpenseRow(members, e, filter)
                HorizontalDivider()
            }
        }
    }
}

@Composable
private fun ExpenseRow(members: List<Member>, e: Expense, filter: String?) {
    val payer = members.nameOf(e.paidBy)
    if (e.kind == ExpenseKind.REPAYMENT) {
        ListItem(
            headlineContent = { Text(stringResource(R.string.paid_back, payer, members.nameOf(e.shares.firstOrNull() ?: ""))) },
            trailingContent = { Text(money(e.cents)) },
        )
        return
    }
    val part = filter?.let { f -> sharesOf(e).firstOrNull { it.first == f }?.second }
    ListItem(
        headlineContent = { Text(e.title) },
        supportingContent = {
            Text(stringResource(R.string.paid_for, payer, money(e.cents)) + " · " +
                pluralStringResource(R.plurals.split_between, e.shares.size, e.shares.size))
        },
        trailingContent = {
            if (filter != null && part != null) Text(stringResource(R.string.share_of, members.nameOf(filter), money(part)))
            else if (filter == null) Text(money(e.cents))
        },
    )
}

private val DAY = DateTimeFormatter.ofPattern("EEE d MMM", Locale.ENGLISH)

private fun dayLabel(day: String): String = try { LocalDate.parse(day).format(DAY) } catch (e: Exception) { day }
