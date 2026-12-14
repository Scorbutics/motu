package dev.motu.android

import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable

/**
 * What every island of THIS app renders inside: the host's own theme, as MainActivity applies it.
 * The renderer never invents providers; this file is the app's declaration of them (cf. a region's
 * `providers` on the web).
 */
@Composable
fun MotuProviders(content: @Composable () -> Unit) {
    MaterialTheme { Surface { content() } }
}
