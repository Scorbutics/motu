package dev.example.hello

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource
import androidx.compose.ui.unit.dp

/** Stateless: renders the count it is given. */
@Composable
fun CountSummary(count: Int) {
    Column(modifier = Modifier.padding(16.dp)) {
        Text(stringResource(R.string.count, count), style = MaterialTheme.typography.headlineSmall)
        if (count == 0) Text(stringResource(R.string.nothing_counted))
    }
}
