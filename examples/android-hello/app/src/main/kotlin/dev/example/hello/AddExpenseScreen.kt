package dev.example.hello

import androidx.compose.foundation.layout.Column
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

/** The add-expense screen's arrangement: the form, and under it what the expense will mean for each person. */
@OptIn(ExperimentalMaterial3Api::class)
@Composable
fun AddExpenseScreen(form: @Composable () -> Unit, preview: @Composable () -> Unit) {
    SettleTheme {
        Scaffold(topBar = { TopAppBar(title = { Text(stringResource(R.string.add_expense_title)) }) }) { padding ->
            Column(Modifier.padding(padding).verticalScroll(rememberScrollState())) {
                form()
                preview()
            }
        }
    }
}
