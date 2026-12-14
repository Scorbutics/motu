package dev.example.hello

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.pluralStringResource
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

/**
 * Stateless: shows how many taps so far and asks for the next count through [onIncrement]. Each tap
 * adds [step] (chosen in Settings); the button says so when it is more than one.
 */
@Composable
fun CounterControls(count: Int, step: Int = 1, label: String? = null, onIncrement: (Int) -> Unit) {
    Row(
        modifier = Modifier.padding(16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(pluralStringResource(R.plurals.taps, count, count))
        Button(onClick = { onIncrement(count + step) }) {
            Text(label ?: if (step == 1) stringResource(R.string.add) else stringResource(R.string.add_step, step))
        }
    }
}
