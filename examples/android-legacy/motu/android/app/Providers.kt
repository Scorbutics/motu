package dev.motu.android

import androidx.compose.runtime.Composable

/**
 * What every island of THIS app renders inside when shown alone. Rooftop Inspect has no Compose: its
 * islands are Views and Fragments, and the theme they inflate with is the one its manifest names, read by
 * the renderer — so nothing is declared here.
 */
@Composable
fun MotuProviders(content: @Composable () -> Unit) {
    content()
}
