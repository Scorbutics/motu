package dev.example.hello

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.foundation.layout.Column
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.Surface
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue

class MainActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                Surface {
                    // The host: it owns the state and arranges the two stateless islands.
                    var count by remember { mutableIntStateOf(0) }
                    Column {
                        CounterControls(count = count, onIncrement = { count = it })
                        CountSummary(count = count)
                    }
                }
            }
        }
    }
}
