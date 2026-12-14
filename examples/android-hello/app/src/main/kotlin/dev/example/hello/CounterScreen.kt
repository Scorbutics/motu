package dev.example.hello

import androidx.compose.foundation.layout.Column
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.Composable

/**
 * The counter screen's arrangement: the theme, the surface and the column the two parts sit in. It
 * holds no state and decides nothing — [MainActivity] passes in what fills each place.
 */
@Composable
fun CounterScreen(controls: @Composable () -> Unit, summary: @Composable () -> Unit) {
    MaterialTheme {
        Surface {
            Column {
                controls()
                summary()
            }
        }
    }
}
