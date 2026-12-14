package dev.example.hello

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.selection.selectable
import androidx.compose.foundation.selection.selectableGroup
import androidx.compose.material3.Button
import androidx.compose.material3.RadioButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.semantics.Role
import androidx.compose.ui.unit.dp

/** The steps a tap can add. */
val STEPS = listOf(1, 2, 5)

/** Stateless: the step chosen so far ([step]), a new choice through [onStep], and [onSave] to keep it. */
@Composable
fun StepPicker(step: Int, onStep: (Int) -> Unit, onSave: () -> Unit) {
    Column(modifier = Modifier.padding(16.dp)) {
        Text(stringResource(R.string.step_question))
        Column(Modifier.selectableGroup()) {
            for (s in STEPS) {
                Row(
                    Modifier.selectable(selected = s == step, onClick = { onStep(s) }, role = Role.RadioButton).padding(vertical = 4.dp),
                    verticalAlignment = Alignment.CenterVertically,
                ) {
                    RadioButton(selected = s == step, onClick = null)
                    Text("$s", modifier = Modifier.padding(start = 8.dp))
                }
            }
        }
        Button(onClick = onSave, modifier = Modifier.padding(top = 8.dp)) { Text(stringResource(R.string.save)) }
    }
}
