package dev.motu.android

import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable
import dev.example.hello.SettleTheme

/**
 * What every island of THIS app renders inside when it is shown alone: the app's own theme
 * (`SettleTheme`, the one each of its screens applies), called — never copied. The renderer never
 * invents providers; this file is the app's declaration of them (cf. a region's `providers` on the web).
 */
@Composable
fun MotuProviders(content: @Composable () -> Unit) {
    SettleTheme { Surface { content() } }
}
