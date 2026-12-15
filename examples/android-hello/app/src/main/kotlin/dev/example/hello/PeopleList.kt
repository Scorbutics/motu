package dev.example.hello

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.ListItem
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role

/** Stateless: the group's members, [me] among them marked; picking someone else says "this is me" through [onMe]. */
@Composable
fun PeopleList(members: List<Member> = emptyList(), me: String? = null, onMe: (String) -> Unit) {
    Column(Modifier.selectableGroup()) {
        for (m in members) {
            val mine = m.id == me
            ListItem(
                modifier = Modifier.selectable(selected = mine, role = Role.RadioButton, onClick = { onMe(m.id) }),
                leadingContent = { RadioButton(selected = mine, onClick = null) },
                headlineContent = { Text(m.name) },
                supportingContent = if (mine) ({ Text(stringResource(R.string.this_is_me)) }) else null,
            )
        }
    }
}
