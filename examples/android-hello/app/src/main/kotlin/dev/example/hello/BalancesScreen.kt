package dev.example.hello

import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.ExperimentalMaterial3Api
import androidx.compose.material3.HorizontalDivider
import androidx.compose.material3.Scaffold
import androidx.compose.material3.Text
import androidx.compose.material3.TopAppBar
import androidx.compose.runtime.Composable
import androidx.compose.ui.Modifier
import androidx.compose.ui.res.stringResource

/** The balances screen's arrangement: where everyone stands, then the plan that settles it. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun BalancesScreen(balances: @Composable () -> Unit, plan: @Composable () -> Unit) {
    SettleTheme {
        Scaffold(topBar = { TopAppBar(title = { Text(stringResource(R.string.balances_title)) }) }) { padding ->
            Column(Modifier.padding(padding).verticalScroll(rememberScrollState())) {
                balances()
                HorizontalDivider()
                plan()
            }
        }
    }
}
