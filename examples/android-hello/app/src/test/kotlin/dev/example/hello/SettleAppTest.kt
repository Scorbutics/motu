package dev.example.hello

import android.app.Activity
import android.content.Intent
import androidx.compose.ui.test.assertIsEnabled
import androidx.compose.ui.test.assertIsNotEnabled
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.onAllNodesWithText
import androidx.compose.ui.test.onNodeWithContentDescription
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.compose.ui.test.performScrollTo
import androidx.compose.ui.test.performTextInput
import androidx.compose.ui.test.performTextReplacement
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadows.ShadowToast

private fun store() = LedgerStore(ApplicationProvider.getApplicationContext())

/** The group screen on a first launch: the sample group, nobody picked as "me" yet. */
@RunWith(AndroidJUnit4::class)
class GroupScreenTest {
    @get:Rule val rule = createAndroidComposeRule<MainActivity>()

    @Test fun firstLaunchShowsTheSampleGroup() {
        rule.onNodeWithText("Lisbon weekend").assertExists()
        rule.onNodeWithText("4 people · €611.55 spent").assertExists()
        rule.onNodeWithText("Who are you? Pick yourself in People.").assertExists()
        rule.onNodeWithText("Dinner in Alfama").assertExists()
        rule.onNodeWithText("Dev paid Ana back").assertExists()
    }

    @Test fun filteringShowsOnePersonsPart() {
        rule.onNodeWithText("Ben").performClick()
        rule.onNodeWithText("Pastéis de nata").assertDoesNotExist()
        rule.onAllNodesWithText("Ben's part: €90.00").fetchSemanticsNodes().let { assertEquals(1, it.size) }
        rule.onNodeWithText("Ben's part: €32.10").assertExists()
        rule.onNodeWithText("Everyone").performClick()
        rule.onNodeWithText("Pastéis de nata").assertExists()
    }

    @Test fun knowingWhoYouAreShowsWhereYouStand() {
        store().me = "ana"
        rule.activityRule.scenario.recreate()
        rule.onNodeWithText("You are owed €212.06").assertExists()
    }

    @Test fun addExpenseAnswersWithTheTitle() {
        rule.onNodeWithText("Add expense").performClick()
        val started = shadowOf(rule.activity).nextStartedActivityForResult
        assertEquals(AddExpenseActivity::class.java.name, started.intent.component?.className)
        shadowOf(rule.activity).receiveResult(started.intent, Activity.RESULT_OK, Intent().putExtra(AddExpenseActivity.EXTRA_TITLE, "Taxi"))
        assertEquals("Added “Taxi”", ShadowToast.getTextOfLatestToast())
    }

    @Test fun balancesAndPeopleAreTheirOwnScreens() {
        rule.onNodeWithText("Balances").performClick()
        assertEquals(BalancesActivity::class.java.name, shadowOf(rule.activity).nextStartedActivity.component?.className)
        rule.onNodeWithText("People").performClick()
        assertEquals(PeopleActivity::class.java.name, shadowOf(rule.activity).nextStartedActivity.component?.className)
    }
}

@RunWith(AndroidJUnit4::class)
class AddExpenseTest {
    @get:Rule val rule = createAndroidComposeRule<AddExpenseActivity>()

    @Test fun saveWaitsForEverythingThenKeepsTheExpense() {
        rule.onNodeWithText("Say what it was for", substring = true).assertExists()
        rule.onNodeWithText("Save").assertIsNotEnabled()
        rule.onNodeWithText("What was it for?").performTextInput("Taxi")
        rule.onNodeWithText("Amount (€)").performTextInput("10")
        rule.onNodeWithText("Pick who paid", substring = true).assertExists()
        rule.onAllNodesWithText("Ben")[0].performClick() // the payer chip comes before the split checkbox
        rule.onNodeWithText("Ben pays €10.00").assertExists()
        rule.onNodeWithText("Ana owes €2.50").assertExists()
        rule.onNodeWithText("Ben's own part: €2.50").assertExists()
        rule.onAllNodesWithText("Dev")[1].performClick() // Dev is out of this one
        rule.onNodeWithText("Ana owes €3.34").assertExists()
        rule.onNodeWithText("Save").performScrollTo().assertIsEnabled().performClick()

        val shadow = shadowOf(rule.activity)
        assertEquals(Activity.RESULT_OK, shadow.resultCode)
        assertEquals("Taxi", shadow.resultIntent.getStringExtra(AddExpenseActivity.EXTRA_TITLE))
        val saved = store().group.expenses.last()
        assertEquals(listOf("ana", "ben", "chloe"), saved.shares)
        assertEquals(1000L, saved.cents)
        assertTrue(rule.activity.isFinishing)
    }

    @Test fun aBadAmountIsNamed() {
        rule.onNodeWithText("Amount (€)").performTextInput("12.345")
        rule.onNodeWithText("The amount should look like 12.50", substring = true).assertExists()
    }
}

@RunWith(AndroidJUnit4::class)
class BalancesTest {
    @get:Rule val rule = createAndroidComposeRule<BalancesActivity>()

    @Test fun showsWhereEveryoneStandsAndThePlan() {
        rule.onNodeWithText("Ana is owed €212.06").assertExists()
        rule.onNodeWithText("Dev owes €96.68").assertExists()
        rule.onNodeWithText("Dev pays Ana €96.68").assertExists()
        rule.onNodeWithText("Ben pays Ana €92.29").assertExists()
        rule.onNodeWithText("Chloé pays Ana €23.09").assertExists()
    }

    @Test fun markingAPaymentRecordsIt() {
        rule.onNodeWithContentDescription("Mark Dev paying Ana as done").performClick()
        rule.onNodeWithText("Dev is even").assertExists()
        rule.onNodeWithText("Dev pays Ana €96.68").assertDoesNotExist()
        assertEquals("Recorded: Dev paid Ana €96.68", ShadowToast.getTextOfLatestToast())
        assertEquals(ExpenseKind.REPAYMENT, store().group.expenses.last().kind)
    }

    @Test fun sharingSendsThePlanAsText() {
        rule.onNodeWithText("Share the plan").performScrollTo().performClick()
        val chooser = shadowOf(rule.activity).nextStartedActivity
        assertEquals(Intent.ACTION_CHOOSER, chooser.action)
        @Suppress("DEPRECATION")
        val send = chooser.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)!!
        assertEquals("Lisbon weekend — to settle up:\nDev pays Ana €96.68\nBen pays Ana €92.29\nChloé pays Ana €23.09", send.getStringExtra(Intent.EXTRA_TEXT))
    }
}

@RunWith(AndroidJUnit4::class)
class PeopleTest {
    @get:Rule val rule = createAndroidComposeRule<PeopleActivity>()

    @Test fun pickingYourselfIsRemembered() {
        rule.onNodeWithText("Ben").performClick()
        rule.onNodeWithText("This is me").assertExists()
        assertEquals("ben", store().me)
        assertEquals("You are Ben", ShadowToast.getTextOfLatestToast())
    }

    @Test fun addingSomeoneJoinsTheGroupAndANameIsNotTakenTwice() {
        rule.onNodeWithText("Name").performTextInput("ana")
        rule.onNodeWithText("Ana is already in the group").assertExists()
        rule.onNodeWithText("Add").assertIsNotEnabled()
        rule.onNodeWithText("ana").performTextReplacement("Eve")
        rule.onNodeWithText("Add").performClick()
        rule.onNodeWithText("Eve").assertExists()
        assertEquals("Eve joined the group", ShadowToast.getTextOfLatestToast())
        assertEquals(Member("eve", "Eve"), store().group.members.last())
    }
}
