package dev.example.hello

import android.content.Context

/**
 * Where the counter lives between launches: SharedPreferences. The count, the step a tap adds, and
 * every count reached (oldest first), so History can list them.
 */
class CounterStore(context: Context) {
    private val prefs = context.getSharedPreferences("counter", Context.MODE_PRIVATE)

    var count: Int
        get() = prefs.getInt(KEY_COUNT, 0)
        private set(value) { prefs.edit().putInt(KEY_COUNT, value).apply() }

    var step: Int
        get() = prefs.getInt(KEY_STEP, 1)
        set(value) { prefs.edit().putInt(KEY_STEP, value).apply() }

    val totals: List<Int>
        get() = prefs.getString(KEY_TOTALS, "").orEmpty().split(',').filter { it.isNotEmpty() }.map { it.toInt() }

    /** The counter reached [total]: remember it. */
    fun reached(total: Int) {
        count = total
        prefs.edit().putString(KEY_TOTALS, (totals + total).joinToString(",")).apply()
    }

    private companion object {
        const val KEY_COUNT = "count"
        const val KEY_STEP = "step"
        const val KEY_TOTALS = "totals"
    }
}
