package dev.example.hello

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            // The host: it owns the state and fills the screen's two places with the stateless islands.
            var count by remember { mutableIntStateOf(0) }
            CounterScreen(
                controls = { CounterControls(count = count, onIncrement = { count = it }) },
                summary = { CountSummary(count = count) },
            )
        }
    }
}
