package dev.example.hello

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

/**
 * Stateless: where the counter leads. Each button only ASKS; the host decides what it means (an
 * Activity for Settings and History, the system's share sheet for Share).
 */
@Composable
fun CounterActions(onOpenSettings: () -> Unit, onOpenHistory: () -> Unit, onShare: () -> Unit) {
    Row(modifier = Modifier.padding(horizontal = 16.dp), horizontalArrangement = Arrangement.spacedBy(8.dp)) {
        OutlinedButton(onClick = onOpenSettings) { Text(stringResource(R.string.open_settings)) }
        OutlinedButton(onClick = onOpenHistory) { Text(stringResource(R.string.open_history)) }
        OutlinedButton(onClick = onShare) { Text(stringResource(R.string.share)) }
    }
}
