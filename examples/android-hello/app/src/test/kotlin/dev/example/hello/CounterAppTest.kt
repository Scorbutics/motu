package dev.example.hello

import android.app.Activity
import android.content.Intent
import androidx.compose.ui.test.assertIsSelected
import androidx.compose.ui.test.junit4.createAndroidComposeRule
import androidx.compose.ui.test.junit4.createEmptyComposeRule
import androidx.test.core.app.ActivityScenario
import androidx.compose.ui.test.onNodeWithText
import androidx.compose.ui.test.performClick
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import org.junit.Assert.assertEquals
import org.junit.Assert.assertNull
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadows.ShadowToast

/** The counter app's own behaviour: what a tap stores, and what each screen hands the next. */
@RunWith(AndroidJUnit4::class)
class CounterAppTest {
    @get:Rule val rule = createAndroidComposeRule<MainActivity>()

    @Test fun aTapCountsAndIsRemembered() {
        rule.onNodeWithText("0 taps").assertExists()
        rule.onNodeWithText("Add").performClick()
        rule.onNodeWithText("1 tap").assertExists()
        rule.onNodeWithText("Count: 1").assertExists()
        val store = CounterStore(ApplicationProvider.getApplicationContext())
        assertEquals(1, store.count)
        assertEquals(listOf(1), store.totals)
    }

    @Test fun settingsAnswersWithTheStep() {
        rule.onNodeWithText("Settings").performClick()
        val started = shadowOf(rule.activity).nextStartedActivityForResult
        assertEquals(SettingsActivity::class.java.name, started.intent.component?.className)
        assertEquals(1, started.intent.getIntExtra(SettingsActivity.EXTRA_STEP, -1))

        shadowOf(rule.activity).receiveResult(started.intent, Activity.RESULT_OK,
            Intent().putExtra(SettingsActivity.EXTRA_STEP, 5))
        rule.onNodeWithText("Add 5").performClick()
        rule.onNodeWithText("5 taps").assertExists()
        assertEquals("Each tap now adds 5", ShadowToast.getTextOfLatestToast())
        assertEquals(5, CounterStore(ApplicationProvider.getApplicationContext()).step)
    }

    @Test fun backFromSettingsKeepsTheStep() {
        rule.onNodeWithText("Settings").performClick()
        val started = shadowOf(rule.activity).nextStartedActivityForResult
        shadowOf(rule.activity).receiveResult(started.intent, Activity.RESULT_CANCELED, null)
        rule.onNodeWithText("Add").assertExists()
        assertNull(ShadowToast.getTextOfLatestToast())
    }

    @Test fun historyIsHandedEveryCountReached() {
        rule.onNodeWithText("Add").performClick()
        rule.onNodeWithText("Add").performClick()
        rule.onNodeWithText("History").performClick()
        val started = shadowOf(rule.activity).nextStartedActivity
        assertEquals(HistoryActivity::class.java.name, started.component?.className)
        assertEquals(arrayListOf(1, 2), started.getIntegerArrayListExtra(HistoryActivity.EXTRA_TOTALS))
    }

    @Test fun shareOffersTheCountAsText() {
        rule.onNodeWithText("Add").performClick()
        rule.onNodeWithText("Share").performClick()
        val chooser = shadowOf(rule.activity).nextStartedActivity
        assertEquals(Intent.ACTION_CHOOSER, chooser.action)
        @Suppress("DEPRECATION")
        val send = chooser.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)!!
        assertEquals(Intent.ACTION_SEND, send.action)
        assertEquals("I counted to 1.", send.getStringExtra(Intent.EXTRA_TEXT))
    }
}

@RunWith(AndroidJUnit4::class)
class SettingsActivityTest {
    @get:Rule val rule = createAndroidComposeRule<SettingsActivity>()

    @Test fun saveAnswersWithThePickedStep() {
        rule.onNodeWithText("1").assertIsSelected()
        rule.onNodeWithText("5").performClick()
        rule.onNodeWithText("Save").performClick()
        val shadow = shadowOf(rule.activity)
        assertEquals(Activity.RESULT_OK, shadow.resultCode)
        assertEquals(5, shadow.resultIntent.getIntExtra(SettingsActivity.EXTRA_STEP, -1))
        assert(rule.activity.isFinishing)
    }
}

@RunWith(AndroidJUnit4::class)
class HistoryActivityTest {
    @get:Rule val rule = createEmptyComposeRule()

    @Test fun listsNewestFirstWithWhatEachTapAdded() {
        val intent = Intent(ApplicationProvider.getApplicationContext(), HistoryActivity::class.java)
            .putIntegerArrayListExtra(HistoryActivity.EXTRA_TOTALS, arrayListOf(1, 3, 8))
        ActivityScenario.launch<HistoryActivity>(intent).use {
            rule.onNodeWithText("+5 → 8").assertExists()
            rule.onNodeWithText("+2 → 3").assertExists()
            rule.onNodeWithText("+1 → 1").assertExists()
        }
    }

    @Test fun nothingYet() {
        val intent = Intent(ApplicationProvider.getApplicationContext(), HistoryActivity::class.java)
        ActivityScenario.launch<HistoryActivity>(intent).use {
            rule.onNodeWithText("No taps yet").assertExists()
        }
    }
}
