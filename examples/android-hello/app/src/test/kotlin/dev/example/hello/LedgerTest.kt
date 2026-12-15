package dev.example.hello

import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Test

/** The ledger's rules, with no Android: splitting, balances, settling up, parsing, checking a draft. */
class LedgerTest {
    private val ana = Member("ana", "Ana")
    private val ben = Member("ben", "Ben")
    private val cleo = Member("cleo", "Cléo")
    private val all = listOf(ana, ben, cleo)

    private fun spent(cents: Long, by: String, vararg shares: String) =
        Expense(id = "x", title = "t", cents = cents, paidBy = by, shares = shares.toList(), day = "2026-05-01")

    @Test fun splitsToTheCentAndTheFirstGetTheRemainder() {
        assertEquals(listOf(334L, 333L, 333L), splitCents(1000, 3))
        assertEquals(listOf(250L, 250L, 250L, 250L), splitCents(1000, 4))
        assertEquals(1001L, splitCents(1001, 7).sum())
    }

    @Test fun balancesAddUpToZero() {
        val b = balances(all, listOf(spent(1000, "ana", "ana", "ben", "cleo"), spent(500, "ben", "ana", "ben")))
        assertEquals(listOf(Balance("ana", 1000 - 334 - 250L), Balance("ben", 500 - 333 - 250L), Balance("cleo", -333L)), b)
        assertEquals(0L, b.sumOf { it.cents })
    }

    @Test fun aRepaymentMovesMoneyBetweenTwo() {
        val owed = balances(all, listOf(spent(900, "ana", "ana", "ben", "cleo")))
        val after = balances(all, listOf(spent(900, "ana", "ana", "ben", "cleo"), Transfer("ben", "ana", 300).asRepayment("r", "2026-05-02")))
        assertEquals(600L, owed[0].cents)
        assertEquals(300L, after[0].cents)
        assertEquals(0L, after[1].cents)
    }

    @Test fun settlingPaysTheLargestCreditorFirstAndEndsAtZero() {
        val plan = settleUp(listOf(Balance("ana", 700), Balance("ben", -500), Balance("cleo", -200)))
        assertEquals(listOf(Transfer("ben", "ana", 500), Transfer("cleo", "ana", 200)), plan)
        assertEquals(emptyList<Transfer>(), settleUp(listOf(Balance("ana", 0), Balance("ben", 0))))
    }

    @Test fun settlingSplitsADebtBetweenTwoCreditors() {
        val plan = settleUp(listOf(Balance("ana", 300), Balance("ben", 200), Balance("cleo", -500)))
        assertEquals(listOf(Transfer("cleo", "ana", 300), Transfer("cleo", "ben", 200)), plan)
    }

    @Test fun parsesWhatPeopleType() {
        assertEquals(1250L, parseCents("12.50"))
        assertEquals(1250L, parseCents("12,5"))
        assertEquals(1200L, parseCents(" €12 "))
        assertNull(parseCents("12.505"))
        assertNull(parseCents("0"))
        assertNull(parseCents("twelve"))
        assertNull(parseCents("-3"))
    }

    @Test fun aDraftSaysWhatIsMissingInOrder() {
        assertEquals(listOf(Problem.NO_TITLE, Problem.NO_AMOUNT, Problem.NO_PAYER, Problem.NO_SHARES), problems(Draft(), all))
        assertEquals(listOf(Problem.BAD_AMOUNT), problems(Draft("Taxi", "12.3.4", "ana", listOf("ben")), all))
        assertEquals(listOf(Problem.NO_PAYER), problems(Draft("Taxi", "12", "zoe", listOf("ben")), all))
        assertEquals(emptyList<Problem>(), problems(Draft("Taxi", "12", "ana", listOf("ben")), all))
    }

    @Test fun aSavedDraftKeepsTheGroupsOrder() {
        val e = Draft(" Taxi ", "18", "ben", listOf("cleo", "ana")).toExpense("e9", "2026-05-04", all)
        assertEquals(Expense("e9", "Taxi", 1800, "ben", listOf("ana", "cleo"), "2026-05-04"), e)
    }

    @Test fun moneyReadsAsEuros() {
        assertEquals("€0.05", money(5))
        assertEquals("€1,234.50", money(123450))
        assertEquals("-€3.00", money(-300))
    }

    @Test fun idsAreUniqueSlugs() {
        assertEquals("zoe-b", idFor("Zoe B.", listOf("ana")))
        assertEquals("ana-2", idFor("Ana", listOf("ana")))
        assertEquals("member", idFor("Éé", emptyList()))
    }
}
