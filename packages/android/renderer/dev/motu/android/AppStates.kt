package dev.motu.android

import android.app.Activity

/**
 * The starting states an app's lagoon makes, by name (`nativeApp({ state })`, NRP `launch`): implemented by the
 * Application the tests run on (Robolectric's `Test<Application>`). iOS has the same in `MotuIsland.states`.
 */
interface MotuStates {
    val motuStates: Map<String, MotuState>
}

/**
 * One state. [permissions] are those the person gave before; [start] puts the app there through its own code, once the
 * first Activity is resumed, at each launch in this state. A fresh launch clears the app's stored data first, so what
 * [start] stores does not reach the next one.
 */
class MotuState(val permissions: List<String> = emptyList(), val start: (Activity) -> Unit)
