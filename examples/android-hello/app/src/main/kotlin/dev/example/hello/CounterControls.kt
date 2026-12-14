package dev.example.hello

import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Button
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp

/** Stateless: shows how many taps so far and asks for the next count through [onIncrement]. */
@Composable
fun CounterControls(count: Int, label: String = "Add", onIncrement: (Int) -> Unit) {
    Row(
        modifier = Modifier.padding(16.dp),
        horizontalArrangement = Arrangement.spacedBy(12.dp),
        verticalAlignment = Alignment.CenterVertically,
    ) {
        Text(if (count == 1) "1 tap" else "$count taps")
        Button(onClick = { onIncrement(count + 1) }) { Text(label) }
    }
}
