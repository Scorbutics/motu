package dev.example.hello

import android.app.Activity
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue

/**
 * Pick the step a tap adds. Save answers the counter with it; Back (the system's) leaves without an
 * answer, so the counter keeps its step.
 */
class SettingsActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val initial = intent.getIntExtra(EXTRA_STEP, 1)
        setContent {
            var step by rememberSaveable { mutableIntStateOf(initial) }
            SettingsScreen(picker = {
                StepPicker(step = step, onStep = { step = it }, onSave = {
                    setResult(Activity.RESULT_OK, Intent().putExtra(EXTRA_STEP, step))
                    finish()
                })
            })
        }
    }

    companion object {
        const val EXTRA_STEP = "dev.example.hello.STEP"
    }
}
