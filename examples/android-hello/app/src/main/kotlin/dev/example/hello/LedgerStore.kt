package dev.example.hello

import android.content.Context
import org.json.JSONArray
import org.json.JSONObject

/**
 * Where the group lives between launches: SharedPreferences, as JSON. A first launch starts from the
 * sample group shipped in `res/raw/sample_group.json` (the same file the app's previews read), and
 * nobody is "me" until the person picks themselves in People.
 */
class LedgerStore(private val context: Context) {
    private val prefs = context.getSharedPreferences("ledger", Context.MODE_PRIVATE)

    var group: Group
        get() = prefs.getString(KEY_GROUP, null)?.let { GroupJson.read(it) } ?: sample()
        private set(value) { prefs.edit().putString(KEY_GROUP, GroupJson.write(value)).apply() }

    /** The member id of the person holding the phone, or null until they say. */
    var me: String?
        get() = prefs.getString(KEY_ME, null)
        set(value) { prefs.edit().putString(KEY_ME, value).apply() }

    fun add(expense: Expense) { group = group.let { it.copy(expenses = it.expenses + expense) } }

    fun addMember(name: String): Member {
        val g = group
        val m = Member(idFor(name, g.members.map { it.id }), name.trim())
        group = g.copy(members = g.members + m)
        return m
    }

    /** A fresh id for an expense. */
    fun nextExpenseId(): String = "e" + (prefs.getLong(KEY_SEQ, 100L) + 1).also { prefs.edit().putLong(KEY_SEQ, it).apply() }

    private fun sample(): Group =
        GroupJson.read(context.resources.openRawResource(R.raw.sample_group).bufferedReader().use { it.readText() })

    private companion object {
        const val KEY_GROUP = "group"
        const val KEY_ME = "me"
        const val KEY_SEQ = "seq"
    }
}

/** A [Group] as JSON: the shape of `res/raw/sample_group.json`, field names as the data classes name them. */
object GroupJson {
    fun read(text: String): Group {
        val o = JSONObject(text)
        val members = o.getJSONArray("members").objects().map { Member(it.getString("id"), it.getString("name")) }
        val expenses = o.getJSONArray("expenses").objects().map {
            Expense(
                id = it.getString("id"),
                title = it.getString("title"),
                cents = it.getLong("cents"),
                paidBy = it.getString("paidBy"),
                shares = it.getJSONArray("shares").let { a -> List(a.length()) { i -> a.getString(i) } },
                day = it.getString("day"),
                kind = ExpenseKind.valueOf(it.optString("kind", ExpenseKind.SPENT.name)),
            )
        }
        return Group(o.getString("name"), members, expenses)
    }

    fun write(g: Group): String = JSONObject()
        .put("name", g.name)
        .put("members", JSONArray(g.members.map { JSONObject().put("id", it.id).put("name", it.name) }))
        .put("expenses", JSONArray(g.expenses.map {
            JSONObject().put("id", it.id).put("title", it.title).put("cents", it.cents).put("paidBy", it.paidBy)
                .put("shares", JSONArray(it.shares)).put("day", it.day).put("kind", it.kind.name)
        }))
        .toString()

    private fun JSONArray.objects(): List<JSONObject> = List(length()) { getJSONObject(it) }
}
