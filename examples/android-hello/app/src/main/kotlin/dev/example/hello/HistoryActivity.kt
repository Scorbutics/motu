package dev.example.hello

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent

/** Every count the counter reached, as the counter hands them over. Back returns to the counter. */
class HistoryActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val totals = intent.getIntegerArrayListExtra(EXTRA_TOTALS).orEmpty()
        setContent {
            HistoryScreen(history = { TapHistory(totals = totals) })
        }
    }

    companion object {
        const val EXTRA_TOTALS = "dev.example.hello.TOTALS"
    }
}
