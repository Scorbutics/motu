package dev.motu.android

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable

/** What every island of this app renders inside when shown alone: the theme MainActivity applies. */
@Composable
fun MotuProviders(content: @Composable () -> Unit) {
    MaterialTheme { Surface { content() } }
}
