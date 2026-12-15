package dev.example.hello

import androidx.compose.foundation.horizontalScroll
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.FilterChip
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.contentDescription
import androidx.compose.ui.semantics.semantics
import androidx.compose.ui.unit.dp

/** Stateless: whose expenses to show ([selected], null for everyone), a new choice through [onSelect]. */
@Composable
fun MemberFilter(members: List<Member> = emptyList(), selected: String? = null, onSelect: (String?) -> Unit) {
    val label = stringResource(R.string.filter_label)
    Row(
        Modifier.horizontalScroll(rememberScrollState()).padding(horizontal = 16.dp)
            .semantics { contentDescription = label }.selectableGroup(),
        horizontalArrangement = Arrangement.spacedBy(8.dp),
    ) {
        FilterChip(selected = selected == null, onClick = { onSelect(null) }, label = { Text(stringResource(R.string.filter_everyone)) })
        for (m in members) {
            FilterChip(selected = selected == m.id, onClick = { onSelect(m.id) }, label = { Text(m.name) })
        }
    }
}
