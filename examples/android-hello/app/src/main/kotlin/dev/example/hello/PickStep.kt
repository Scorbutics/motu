package dev.example.hello

import android.app.Activity
import android.content.Context
import android.content.Intent
import androidx.activity.result.contract.ActivityResultContract

/** Open Settings with the current step; get back the step saved there, or null when Back discarded it. */
class PickStep : ActivityResultContract<Int, Int?>() {
    override fun createIntent(context: Context, input: Int): Intent =
        Intent(context, SettingsActivity::class.java).putExtra(SettingsActivity.EXTRA_STEP, input)

    override fun parseResult(resultCode: Int, intent: Intent?): Int? =
        if (resultCode == Activity.RESULT_OK) intent?.getIntExtra(SettingsActivity.EXTRA_STEP, 1) else null
}
