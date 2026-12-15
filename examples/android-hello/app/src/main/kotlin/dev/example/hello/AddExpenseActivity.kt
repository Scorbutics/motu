package dev.example.hello

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContract
import androidx.compose.runtime.getValue
import androidx.compose.runtime.saveable.listSaver
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import java.time.LocalDate

/**
 * Write an expense. It starts paid by you (when the app knows who you are) and split between
 * everyone; Save keeps it and answers the group with its title, Back leaves without one.
 */
class AddExpenseActivity : ComponentActivity() {
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val store = LedgerStore(this)
        val members = store.group.members
        val start = Draft(paidBy = store.me, shares = members.map { it.id })
        setContent {
            var draft by rememberSaveable(stateSaver = DraftSaver) { mutableStateOf(start) }
            AddExpenseScreen(
                form = {
                    ExpenseForm(members = members, draft = draft, onDraft = { draft = it }, onSave = {
                        if (problems(draft, members).isEmpty()) {
                            val expense = draft.toExpense(store.nextExpenseId(), LocalDate.now().toString(), members)
                            store.add(expense)
                            setResult(Activity.RESULT_OK, Intent().putExtra(EXTRA_TITLE, expense.title))
                            finish()
                        }
                    })
                },
                preview = { SplitPreview(members = members, draft = draft) },
            )
        }
    }

    /** Launch it; the answer is the saved expense's title, or null. */
    class Contract : ActivityResultContract<Unit, String?>() {
        override fun createIntent(context: Context, input: Unit) = Intent(context, AddExpenseActivity::class.java)
        override fun parseResult(resultCode: Int, intent: Intent?): String? =
            intent?.getStringExtra(EXTRA_TITLE)?.takeIf { resultCode == Activity.RESULT_OK }
    }

    companion object {
        const val EXTRA_TITLE = "dev.example.hello.TITLE"

        private val DraftSaver = listSaver<Draft, Any?>(
            save = { listOf(it.title, it.amount, it.paidBy, ArrayList(it.shares)) },
            restore = {
                @Suppress("UNCHECKED_CAST")
                Draft(it[0] as String, it[1] as String, it[2] as String?, it[3] as List<String>)
            },
        )
    }
}
