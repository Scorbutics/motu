package dev.example.hello

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.lightColorScheme
import androidx.compose.runtime.Composable
import androidx.compose.ui.graphics.Color

/** The app's colours: a teal primary; green for money owed to someone, red for money they owe. */
@Composable
fun SettleTheme(content: @Composable () -> Unit) {
    MaterialTheme(
        colorScheme = lightColorScheme(
            primary = Color(0xFF00696B),
            primaryContainer = Color(0xFF9CF1F2),
            secondaryContainer = Color(0xFFCCE8E8),
        ),
        content = content,
    )
}

val Owed = Color(0xFF1B6E2E)
val Owes = Color(0xFFB3261E)
