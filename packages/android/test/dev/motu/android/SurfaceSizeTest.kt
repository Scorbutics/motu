package dev.motu.android

import android.app.Activity
import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.Color
import android.os.Looper
import android.view.SurfaceView
import android.view.ViewGroup
import android.widget.FrameLayout
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.nio.ByteBuffer
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config

/**
 * A SurfaceView given another size (the phone turned round) under a native producer that goes on posting frames
 * of the size it started with, as an EGL surface made before the turn does: the frame fills the view, scaled.
 * Drawn into the new queue as it was, it stayed in the corner with black around it.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], shadows = [LayerSurfaceView::class, CanvasSurface::class])
class SurfaceSizeTest {
    /** Four quadrants, in the Bitmap's own byte order, as a native producer posts them. */
    private fun quadrants(w: Int, h: Int, colors: List<Int>): ByteBuffer {
        val b = Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888)
        for (y in 0 until h) for (x in 0 until w) b.setPixel(x, y, colors[(if (y < h / 2) 0 else 2) + (if (x < w / 2) 0 else 1)])
        return ByteBuffer.allocateDirect(w * h * 4).also { b.copyPixelsToBuffer(it); it.rewind() }
    }

    private fun arrived(view: SurfaceView): Boolean {
        repeat(300) { if (SurfaceLayers.latch(view.rootView)) return true; Thread.sleep(10) }
        return false
    }

    /** The colours in the middle of the view's four quadrants, as the compositor puts the layer. */
    private fun shown(view: SurfaceView): List<Int> {
        val out = Bitmap.createBitmap(view.rootView.width, view.rootView.height, Bitmap.Config.ARGB_8888)
        SurfaceLayers.drawUnder(view.rootView, Canvas(out))
        val at = IntArray(2).also { view.getLocationInWindow(it) }
        return listOf(1 to 1, 3 to 1, 1 to 3, 3 to 3).map { (x, y) -> out.getPixel(at[0] + view.width * x / 4, at[1] + view.height * y / 4) }
    }

    @Test fun `a producer's frames of the old size fill a view that was given another`() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val view = SurfaceView(activity)
        activity.setContentView(FrameLayout(activity).apply { addView(view, ViewGroup.LayoutParams(100, 50)) })
        shadowOf(Looper.getMainLooper()).idle()
        val colors = listOf(Color.RED, Color.GREEN, Color.BLUE, Color.WHITE)
        assertTrue(Ndk.post(view.holder.surface, quadrants(100, 50, colors), 100, 50, 1))
        assertTrue(arrived(view))
        assertEquals(colors, shown(view))

        view.layoutParams = view.layoutParams.apply { width = 200; height = 100 }
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(200, view.width)
        assertTrue(Ndk.post(view.holder.surface, quadrants(100, 50, colors), 100, 50, 1))
        assertTrue(arrived(view))
        assertEquals(colors, shown(view))
    }
}
