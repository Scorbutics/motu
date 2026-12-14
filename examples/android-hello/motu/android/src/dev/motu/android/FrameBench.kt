package dev.motu.android

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.SideEffect
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.Color
import androidx.compose.ui.graphics.drawscope.rotate
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.text.TextStyle
import androidx.compose.ui.unit.dp
import androidx.compose.ui.unit.sp

/**
 * NRP `frames`: what ONE animation frame costs, the question that decides whether a live surface is
 * worth building (docs/proposals/android-lagoon-webgl-surface.md, step 0). The animations here are
 * the renderer's own, never the app's:
 *
 *   draw       a square turning once a second, its angle read only while drawing: a frame re-draws,
 *              nothing recomposes or re-lays out (the cheapest a moving frame can be)
 *   recompose  the same square, plus a text showing the angle: every frame recomposes and re-lays out
 *   idle       nothing moves: the floor of advancing the clock one frame
 *
 * It is drawn over whatever the renderer shows (opaque), which stays composed underneath.
 */
object FrameBench {
    const val TAG = "motu-frame-bench"

    /** How many times the square was drawn / the text composed: did a frame actually do the work? */
    @Volatile var draws = 0
    @Volatile var compositions = 0
    @Volatile var angle = 0f

    @Composable
    fun Content(kind: String) {
        val transition = rememberInfiniteTransition(label = "motu-bench")
        val turn = transition.animateFloat(
            initialValue = 0f, targetValue = 360f,
            animationSpec = infiniteRepeatable(tween(1000, easing = LinearEasing)), label = "turn",
        )
        Box(Modifier.fillMaxSize().background(Color(0xFFFAFAFA)).testTag(TAG)) { // opaque: it covers the screen
            Column {
                if (kind == "recompose") {
                    val shown = turn.value.toInt() // read in composition: every frame recomposes
                    SideEffect { compositions++ }
                    BasicText("angle $shown", style = TextStyle(fontSize = 40.sp))
                }
                if (kind != "idle") {
                    Canvas(Modifier.size(200.dp)) {
                        draws++
                        val a = turn.value // read while drawing only: a frame invalidates the draw
                        angle = a
                        rotate(a) { drawRect(Color(0xFF6750A4)) }
                    }
                }
            }
        }
    }
}
