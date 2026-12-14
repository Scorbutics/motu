package dev.example.hello

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

/**
 * Stateless: every count the counter reached, newest first, with what each tap added
 * ([totals] oldest first, as the counter records them).
 */
@Composable
fun TapHistory(totals: List<Int>) {
    Column(modifier = Modifier.padding(16.dp)) {
        if (totals.isEmpty()) Text(stringResource(R.string.history_empty))
        for (i in totals.indices.reversed()) {
            val added = totals[i] - (if (i == 0) 0 else totals[i - 1])
            Text(stringResource(R.string.history_entry, added, totals[i]), modifier = Modifier.padding(vertical = 2.dp))
        }
    }
}
