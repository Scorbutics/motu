package dev.example.hello

/**
 * The group's ledger: who is in it, what was spent, and what follows from it — balances and the
 * transfers that settle them. Plain Kotlin with no Android in it, so the rules are unit-tested
 * directly (LedgerTest) and every screen draws from the same functions.
 *
 * Money is in CENTS (Long) everywhere; only [money] turns it into text.
 */
data class Member(val id: String, val name: String)

/** What an expense is: money spent for the group, or one person paying another back. */
enum class ExpenseKind { SPENT, REPAYMENT }

/**
 * [paidBy] paid [cents] for [title] on [day] (ISO date), shared evenly between [shares] (member ids,
 * the payer included when they had a part). A repayment is one person paying back the one in [shares].
 */
data class Expense(
    val id: String,
    val title: String,
    val cents: Long,
    val paidBy: String,
    val shares: List<String>,
    val day: String,
    val kind: ExpenseKind = ExpenseKind.SPENT,
)

data class Group(val name: String, val members: List<Member>, val expenses: List<Expense>)

/** Where one member stands: positive, the group owes them; negative, they owe the group. */
data class Balance(val member: String, val cents: Long)

/** One payment of the plan that settles the group. */
data class Transfer(val from: String, val to: String, val cents: Long)

/** An expense being written: the fields as typed, nothing checked yet. */
data class Draft(
    val title: String = "",
    val amount: String = "",
    val paidBy: String? = null,
    val shares: List<String> = emptyList(),
)

/** Why a draft cannot be saved yet, in the order the form asks. */
enum class Problem { NO_TITLE, NO_AMOUNT, BAD_AMOUNT, NO_PAYER, NO_SHARES }

/**
 * [total] split between [n] people, to the cent: everyone gets the same, and the cents that do not
 * divide go one each to the first in the list (so €10.00 between 3 is 3.34 + 3.33 + 3.33).
 */
fun splitCents(total: Long, n: Int): List<Long> {
    require(n > 0) { "nobody to split between" }
    val base = total / n
    val extra = (total % n).toInt()
    return List(n) { i -> base + if (i < extra) 1 else 0 }
}

/** What each of [shares] owes for [expense], by member id, in the order they are listed. */
fun sharesOf(expense: Expense): List<Pair<String, Long>> =
    expense.shares.zip(splitCents(expense.cents, expense.shares.size))

/** Every member's balance, in the group's order. The balances always add up to zero. */
fun balances(members: List<Member>, expenses: List<Expense>): List<Balance> {
    val net = LinkedHashMap<String, Long>()
    members.forEach { net[it.id] = 0L }
    for (e in expenses) {
        if (e.shares.isEmpty()) continue
        net[e.paidBy] = (net[e.paidBy] ?: 0L) + e.cents
        for ((who, owed) in sharesOf(e)) net[who] = (net[who] ?: 0L) - owed
    }
    return net.map { (id, cents) -> Balance(id, cents) }
}

/**
 * The transfers that bring every balance to zero: the one who owes most pays the one owed most,
 * as much as either allows, until nobody is left. At most one transfer fewer than the people
 * involved. Ties go to the group's order, so the plan is the same every time.
 */
fun settleUp(balances: List<Balance>): List<Transfer> {
    val order = balances.withIndex().associate { (i, b) -> b.member to i }
    val owing = balances.filter { it.cents < 0 }.map { it.member to -it.cents }.toMutableList()
    val owed = balances.filter { it.cents > 0 }.map { it.member to it.cents }.toMutableList()
    val plan = mutableListOf<Transfer>()
    val byAmount = compareByDescending<Pair<String, Long>> { it.second }.thenBy { order[it.first] }
    while (owing.isNotEmpty() && owed.isNotEmpty()) {
        owing.sortWith(byAmount)
        owed.sortWith(byAmount)
        val (from, debt) = owing[0]
        val (to, credit) = owed[0]
        val paid = minOf(debt, credit)
        plan += Transfer(from, to, paid)
        if (debt == paid) owing.removeAt(0) else owing[0] = from to debt - paid
        if (credit == paid) owed.removeAt(0) else owed[0] = to to credit - paid
    }
    return plan
}

/** "12", "12.5", "12,50", "€ 12.50" → cents; null when it is not a positive amount with at most two decimals. */
fun parseCents(text: String): Long? {
    val t = text.trim().removePrefix("€").trim().replace(',', '.')
    val m = Regex("""^(\d{1,7})(?:\.(\d{1,2}))?$""").matchEntire(t) ?: return null
    val cents = m.groupValues[1].toLong() * 100 + m.groupValues[2].padEnd(2, '0').toLong()
    return cents.takeIf { it > 0 }
}

/** Why [draft] cannot be saved, or nothing when it can. */
fun problems(draft: Draft, members: List<Member>): List<Problem> = buildList {
    val ids = members.map { it.id }.toSet()
    if (draft.title.isBlank()) add(Problem.NO_TITLE)
    when {
        draft.amount.isBlank() -> add(Problem.NO_AMOUNT)
        parseCents(draft.amount) == null -> add(Problem.BAD_AMOUNT)
    }
    if (draft.paidBy == null || draft.paidBy !in ids) add(Problem.NO_PAYER)
    if (draft.shares.none { it in ids }) add(Problem.NO_SHARES)
}

/** The expense [draft] describes; call only when [problems] is empty. Shares keep the group's order. */
fun Draft.toExpense(id: String, day: String, members: List<Member>): Expense = Expense(
    id = id,
    title = title.trim(),
    cents = parseCents(amount) ?: error("not an amount: $amount"),
    paidBy = paidBy ?: error("no payer"),
    shares = members.map { it.id }.filter { it in shares },
    day = day,
)

/** [t] done: [Transfer.from] paid [Transfer.to] back, recorded as an expense of its own. */
fun Transfer.asRepayment(id: String, day: String): Expense =
    Expense(id = id, title = "Repayment", cents = cents, paidBy = from, shares = listOf(to), day = day, kind = ExpenseKind.REPAYMENT)

/** Cents as euros: `€1,234.50`, and `-€3.00` below zero. */
fun money(cents: Long): String {
    val abs = kotlin.math.abs(cents)
    val euros = (abs / 100).toString().reversed().chunked(3).joinToString(",").reversed()
    return (if (cents < 0) "-" else "") + "€" + euros + "." + (abs % 100).toString().padStart(2, '0')
}

/** A new member's id from their name: lowercase letters and digits, made unique in [taken]. */
fun idFor(name: String, taken: Collection<String>): String {
    val base = name.trim().lowercase().replace(Regex("[^a-z0-9]+"), "-").trim('-').ifEmpty { "member" }
    var id = base
    var n = 2
    while (id in taken) id = "$base-${n++}"
    return id
}

/** The name a person is shown by; an id nobody has any more shows as itself. */
fun List<Member>.nameOf(id: String): String = firstOrNull { it.id == id }?.name ?: id
