package dev.motu.android

import androidx.compose.animation.core.LinearEasing
import androidx.compose.animation.core.animateFloat
import androidx.compose.animation.core.infiniteRepeatable
import androidx.compose.animation.core.rememberInfiniteTransition
import androidx.compose.animation.core.tween
import androidx.compose.foundation.Canvas
import androidx.compose.foundation.background
import androidx.compose.foundation.border
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.text.BasicTextField
import androidx.compose.foundation.gestures.rememberTransformableState
import androidx.compose.foundation.gestures.transformable
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.size
import androidx.compose.foundation.text.BasicText
import androidx.compose.runtime.Composable
import androidx.compose.runtime.DisposableEffect
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableFloatStateOf
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.remember
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.geometry.Offset
import androidx.compose.ui.graphics.graphicsLayer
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
 *   timer      two counters the app's own timers move, once a second, nothing else moving: one by a
 *              `delay` in an effect (Compose's clock), one by `Handler.postDelayed` (the main looper).
 *              Read back as [delayTicks] / [handlerTicks]: does the live view follow time it does not
 *              animate through?
 *   text       one text field (Compose's BasicTextField), empty: what the keyboard types, read back as
 *              [text]. Tapping it focuses it, and the app then asks for a keyboard.
 *   pinch      a square under Compose's own `transformable` (two fingers: zoom, turn, pan), showing
 *              its scale: what a multi-touch stream does, read back as [scale] / [rotation]. It does
 *              not move by itself.
 *
 * It is drawn over whatever the renderer shows (opaque), which stays composed underneath.
 */
object FrameBench {
    const val TAG = "motu-frame-bench"

    /** How many times the square was drawn / the text composed: did a frame actually do the work? */
    @Volatile var draws = 0
    @Volatile var compositions = 0
    @Volatile var angle = 0f
    /** The text bench's field, as the field holds it. */
    @Volatile var text = ""

    @Composable
    private fun Text() {
        var value by remember { mutableStateOf("").also { text = "" } }
        Box(Modifier.fillMaxSize().background(Color(0xFFFAFAFA)).testTag(TAG)) {
            BasicTextField(
                value = value,
                onValueChange = { value = it; text = it },
                textStyle = TextStyle(fontSize = 22.sp),
                modifier = Modifier.padding(24.dp).fillMaxWidth().border(1.dp, Color(0xFF6750A4)).padding(12.dp),
            )
        }
    }

    /** The timer bench's counters. */
    @Volatile var delayTicks = 0
    @Volatile var handlerTicks = 0

    @Composable
    private fun Timer() {
        var byDelay by remember { mutableIntStateOf(0).also { delayTicks = 0 } }
        var byHandler by remember { mutableIntStateOf(0).also { handlerTicks = 0 } }
        LaunchedEffect(Unit) {
            while (true) { kotlinx.coroutines.delay(1000); byDelay++; delayTicks = byDelay }
        }
        DisposableEffect(Unit) {
            val handler = android.os.Handler(android.os.Looper.getMainLooper())
            val each = object : Runnable {
                override fun run() { byHandler++; handlerTicks = byHandler; handler.postDelayed(this, 1000) }
            }
            handler.postDelayed(each, 1000)
            onDispose { handler.removeCallbacks(each) }
        }
        Box(Modifier.fillMaxSize().background(Color(0xFFFAFAFA)).testTag(TAG)) {
            BasicText("delay: $byDelay s\nHandler: $byHandler s", style = TextStyle(fontSize = 32.sp))
        }
    }

    /** The pinch bench's transform, as `transformable` last applied it. */
    @Volatile var scale = 1f
    @Volatile var rotation = 0f

    @Composable
    private fun Pinch() {
        var zoom by remember { mutableFloatStateOf(1f).also { scale = 1f } }
        var turn by remember { mutableFloatStateOf(0f).also { rotation = 0f } }
        var pan by remember { mutableStateOf(Offset.Zero) }
        val state = rememberTransformableState { z, p, r ->
            zoom *= z; turn += r; pan += p
            scale = zoom; rotation = turn
        }
        Box(Modifier.fillMaxSize().background(Color(0xFFFAFAFA)).transformable(state).testTag(TAG)) {
            BasicText("scale ${"%.2f".format(zoom)} · ${turn.toInt()}°", style = TextStyle(fontSize = 28.sp))
            Canvas(Modifier.size(160.dp).align(Alignment.Center).graphicsLayer {
                scaleX = zoom; scaleY = zoom; rotationZ = turn; translationX = pan.x; translationY = pan.y
            }) { drawRect(Color(0xFF6750A4)) }
        }
    }

    @Composable
    fun Content(kind: String) {
        if (kind == "pinch") return Pinch()
        if (kind == "timer") return Timer()
        if (kind == "text") return Text()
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
