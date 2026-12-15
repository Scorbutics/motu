package dev.example.hello

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

/** "Ana", "Ana and Ben", "Ana, Ben and Chloé". */
fun namesTogether(names: List<String>): String =
    if (names.size <= 1) names.joinToString() else names.dropLast(1).joinToString(", ") + " and " + names.last()

/**
 * A name to add to the group. The text being typed is this field's own; a name already in [members]
 * (whatever its case) is refused before it can be added; until then the field says who the person joins. Adding is [onAdd]'s.
 */
@Composable
fun AddPerson(members: List<Member> = emptyList(), onAdd: (String) -> Unit) {
    var name by rememberSaveable { mutableStateOf("") }
    val trimmed = name.trim()
    val taken = members.firstOrNull { it.name.equals(trimmed, ignoreCase = true) }
    Row(Modifier.padding(16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp), verticalAlignment = Alignment.CenterVertically) {
        OutlinedTextField(
            value = name, onValueChange = { name = it }, singleLine = true, modifier = Modifier.weight(1f),
            label = { Text(stringResource(R.string.add_person_label)) },
            isError = taken != null,
            supportingText = when {
                taken != null -> ({ Text(stringResource(R.string.person_taken, taken.name)) })
                members.isNotEmpty() -> ({ Text(stringResource(R.string.joins, namesTogether(members.map { it.name }))) })
                else -> null
            },
        )
        Button(onClick = { onAdd(trimmed); name = "" }, enabled = trimmed.isNotEmpty() && taken == null) {
            Text(stringResource(R.string.add_person))
        }
    }
}
