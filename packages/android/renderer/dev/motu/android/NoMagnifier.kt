package dev.motu.android

import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements

/**
 * The magnifier, the bubble that follows a finger dragging a text handle, is never shown. The system draws
 * it on a layer of its own over the window (SurfaceControl, a buffer queue), which the sandbox does not
 * have: the real one failed on every frame from a first long press on, and the app then took no more input.
 * Selection, its handles and its toolbar are the app's window's, and work.
 */
@Implements(android.widget.Magnifier::class)
class NoMagnifier {
    @Implementation protected fun show(@Suppress("UNUSED_PARAMETER") x: Float, @Suppress("UNUSED_PARAMETER") y: Float) {}

    @Implementation
    protected fun show(@Suppress("UNUSED_PARAMETER") sourceX: Float, @Suppress("UNUSED_PARAMETER") sourceY: Float,
                       @Suppress("UNUSED_PARAMETER") x: Float, @Suppress("UNUSED_PARAMETER") y: Float) {}

    @Implementation protected fun update() {}

    @Implementation protected fun dismiss() {}
}
