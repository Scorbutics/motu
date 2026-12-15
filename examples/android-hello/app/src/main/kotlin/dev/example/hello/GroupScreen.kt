package dev.example.hello

import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource

/**
 * The group screen's arrangement: the bar, the summary and the filter on top, the expenses scrolling
 * under them, the actions at the bottom. It holds no state and decides nothing — [MainActivity]
 * passes in what fills each place.
 */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun GroupScreen(
    summary: @Composable () -> Unit,
    filter: @Composable () -> Unit,
    expenses: @Composable () -> Unit,
    actions: @Composable () -> Unit = {},
) {
    SettleTheme {
        Scaffold(
            topBar = { TopAppBar(title = { Text(stringResource(R.string.app_name)) }) },
            bottomBar = { actions() },
        ) { padding ->
            Column(Modifier.padding(padding).fillMaxSize()) {
                summary()
                filter()
                Box(Modifier.weight(1f).verticalScroll(rememberScrollState())) { expenses() }
            }
        }
    }
}
