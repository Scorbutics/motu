package dev.example.hello

import android.content.Intent
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.setValue

class MainActivity : ComponentActivity() {
    private lateinit var store: CounterStore
    private var count by mutableIntStateOf(0)
    private var step by mutableIntStateOf(1)

    /** Settings answers with the step to use, or nothing when Back discarded the change. */
    private val pickStep = registerForActivityResult(PickStep()) { picked ->
        if (picked != null && picked != step) {
            step = picked
            store.step = picked
            Toast.makeText(this, getString(R.string.step_set, picked), Toast.LENGTH_SHORT).show()
        }
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        store = CounterStore(this)
        count = store.count
        step = store.step
        setContent {
            // The host: it owns the state and fills the screen's places with the stateless islands.
            CounterScreen(
                controls = {
                    CounterControls(count = count, step = step, onIncrement = { total ->
                        count = total
                        store.reached(total)
                    })
                },
                summary = { CountSummary(count = count) },
                actions = {
                    CounterActions(
                        onOpenSettings = { pickStep.launch(step) },
                        onOpenHistory = {
                            startActivity(Intent(this, HistoryActivity::class.java)
                                .putIntegerArrayListExtra(HistoryActivity.EXTRA_TOTALS, ArrayList(store.totals)))
                        },
                        onShare = {
                            val send = Intent(Intent.ACTION_SEND).setType("text/plain")
                                .putExtra(Intent.EXTRA_TEXT, getString(R.string.share_text, count))
                            startActivity(Intent.createChooser(send, getString(R.string.share_title)))
                        },
                    )
                },
            )
        }
    }
}
