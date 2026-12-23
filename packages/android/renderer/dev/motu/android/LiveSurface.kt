package dev.motu.android

import android.graphics.HardwareRenderer
import android.graphics.PixelFormat
import android.graphics.RenderNode
import android.media.ImageReader
import android.os.SystemClock
import android.view.View
import java.nio.ByteOrder

/**
 * The LIVE surface: the window drawn every frame, for a page that shows animations as they play
 * (docs/proposals/android-lagoon-webgl-surface.md, step 4 on the CPU pipeline).
 *
 * An evidence capture (compose's `captureToImage`, Robolectric's PixelCopy) builds an `ImageReader`
 * per frame, copies the image into a `Bitmap`, and the renderer then reads the bitmap back
 * unpremultiplied: right for one settled frame, ~10 ms of fixed Java per frame on CheerpJ. Here ONE
 * reader and ONE renderer live as long as the window's size does, and a frame is: record what is
 * dirty, sync and draw (render-thread animators advance on the frame time given), read the plane
 * into a reused array. No bitmap, no unpremultiply.
 *
 * [pixels] are the surface's own bytes: Skia's native order, BGRA on the host build (each int,
 * little-endian, is B, G, R, A in memory — the page swaps R and B), and PREMULTIPLIED: exact for the opaque window, slightly dark on translucent pixels — a live view,
 * never evidence. Evidence frames keep going through the capture, which this does not touch.
 */
class LiveSurface private constructor(private val root: View, val width: Int, val height: Int, page: PageHost?) {
    private val reader = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)

    /**
     * On the page's WebGL2 canvas (browser, `?gl`): asked BEFORE the renderer exists, since the page
     * arms the pipeline of the next one created. Frames are then drawn by Skia's GL backend straight
     * onto the canvas; the reader only gives the window its size, and nothing is read back.
     */
    val onCanvas: Boolean = page?.liveOnCanvas() == true

    private val renderer = HardwareRenderer().apply {
        setSurface(reader.surface)
        // Robolectric's screenshot reads these from the theme's Lighting attributes; its defaults.
        val d = root.resources.displayMetrics.density
        setLightSourceGeometry(width / 2f, 0f, 600f * d, 800f * d)
        setLightSourceAlpha(0.039f, 0.19f)
    }
    private val ints = IntArray(width * height)
    private val composite = RenderNode("motu-windows")
    private var lastWindows = 0

    init { live[root.rootView] = this }

    /** A node of this window starting render-thread animators: this renderer runs them (see [WindowRenderer]). */
    fun registerAnimating(node: RenderNode) { registerAnimatingNode.invoke(renderer, node) }

    /**
     * The last frame as BYTES, when the plane's buffer already is a Java array: the browser JVM's JNI
     * bridge copies native memory into a `ByteBuffer.wrap(byte[])`, and walking that copy again through
     * an `IntBuffer` cost ~13 ms a frame on CheerpJ. Null on a JVM whose buffers are direct.
     */
    var bytes: ByteArray? = null
        private set

    /** The last frame as ints (one per pixel, same byte order); filled from [bytes] when that is what we have. */
    val pixels: IntArray
        get() {
            bytes?.let { java.nio.ByteBuffer.wrap(it).order(ByteOrder.LITTLE_ENDIAN).asIntBuffer().get(ints, 0, width * height); bytes = null }
            return ints
        }

    /** Whether the last frame asked for another: something recorded changed, or a render-thread animator runs. */
    var animating = false
        private set

    /** Frames drawn and skipped (nothing dirty, nothing animating: [pixels] still hold the screen). */
    var drawn = 0
        private set
    var skipped = 0
        private set

    /**
     * Record, sync and draw one frame at the sandbox's clock, then read it into [pixels]. Returns the
     * sync result, or -1 when the frame was skipped.
     *
     * hwui skips a frame with no damage, and Robolectric's `ImageReader` then waits forever for an
     * image that never comes. And an evidence capture draws the same views through ANOTHER renderer,
     * which consumes their dirty flags and display-list changes: this renderer then sees no damage
     * although the screen changed. So a frame is either skipped HERE (nothing dirty, the last frame
     * asked for no other, and the caller says nothing else drew since: [force]) or the root is
     * invalidated and the window rastered whole — ~2 ms of wasm on CheerpJ, the cheap part of a frame.
     */
    fun draw(force: Boolean, phase: (String, () -> Unit) -> Unit = { _, b -> b() }): Int {
        val windows = Windows.above(root)
        // A SurfaceView's queue that received a buffer changes the screen with no view dirty.
        val layered = SurfaceLayers.any(root)
        val fresh = layered && SurfaceLayers.latch(root)
        val dirty = fresh || root.isDirty || windows.any { it.root.isDirty } || windows.size != lastWindows
        if (!force && !dirty && !animating && drawn > 0) { skipped++; return -1 }
        lastWindows = windows.size
        root.invalidate()
        windows.forEach { it.root.invalidate() }
        var sync = 0
        phase("record") {
            val base = updateDisplayList.invoke(root) as RenderNode
            if (windows.isEmpty() && !layered) { renderer.setContentRoot(base); return@phase }
            // The device's screen is every window, composited as the window manager stacks them: the
            // Activity, then each dialog or popup at its place — a dialog dims what is under it.
            // Its bounds set at each recording: set once, at construction, the node drew nothing.
            composite.setPosition(0, 0, width, height)
            val c = composite.beginRecording(width, height)
            try {
                if (layered) {
                    // A hole the page fills (it composites the layers itself) must be transparent in every frame:
                    // hwui does not clear an opaque window's buffer before drawing, and what is translucent over
                    // the hole (a halo around a button) piled up from frame to frame. Cleared here.
                    c.drawColor(android.graphics.Color.TRANSPARENT, android.graphics.PorterDuff.Mode.CLEAR)
                    // The compositor's stack: SurfaceView layers, the window in a layer of its own (a
                    // SurfaceView's draw() punches its hole there), then layers ordered on top.
                    SurfaceLayers.drawUnder(root, c)
                    c.saveLayer(null, null)
                    c.drawRenderNode(base)
                    c.restore()
                    SurfaceLayers.drawOver(root, c)
                } else {
                    c.drawRenderNode(base)
                }
                c.enableZ() // a popup's elevation casts its shadow, as the compositor draws it
                for (w in windows) {
                    if (w.dim > 0f) c.drawColor(android.graphics.Color.argb(Math.round(w.dim * 255), 0, 0, 0))
                    val node = updateDisplayList.invoke(w.root) as RenderNode
                    c.save()
                    c.translate(w.x.toFloat(), w.y.toFloat())
                    c.drawRenderNode(node)
                    c.restore()
                }
                c.disableZ()
            } finally {
                composite.endRecording()
            }
            renderer.setContentRoot(composite)
        }
        phase("raster") {
            sync = renderer.createRenderRequest()
                .setVsyncTime(SystemClock.uptimeMillis() * 1_000_000) // the sandbox's clock: animators follow it
                .syncAndDraw()
        }
        animating = dirty || sync and HardwareRenderer.SYNC_REDRAW_REQUESTED != 0
        drawn++
        if (onCanvas) return sync // on the canvas already
        var image: android.media.Image? = null
        phase("acquire") { image = reader.acquireNextImage() }
        val img = image ?: return sync
        phase("read") { read(img) }
        return sync
    }

    private fun read(image: android.media.Image) {
        try {
            val plane = image.planes[0]
            val buffer = plane.buffer
            val stride = plane.rowStride / 4
            if (buffer.hasArray() && buffer.arrayOffset() == 0 && stride == width && buffer.array().size == width * height * 4) {
                bytes = buffer.array() // already a copy the image does not own
                return
            }
            bytes = null
            val view = buffer.order(ByteOrder.LITTLE_ENDIAN).asIntBuffer()
            if (stride == width) {
                view.get(ints, 0, width * height)
            } else {
                for (y in 0 until height) { view.position(y * stride); view.get(ints, y * width, width) }
            }
        } finally {
            image.close()
        }
    }

    fun close() {
        live.remove(root.rootView, this)
        renderer.destroy()
        reader.close()
    }

    companion object {
        private val live = java.util.WeakHashMap<View, LiveSurface>()
        private val registerAnimatingNode = HardwareRenderer::class.java.getMethod("registerAnimatingRenderNode", RenderNode::class.java)

        /** The live surface drawing the window whose root view is [windowRoot], if one is. */
        fun drawing(windowRoot: View?): LiveSurface? = windowRoot?.let { live[it] }

        private val updateDisplayList = View::class.java.getDeclaredMethod("updateDisplayListIfDirty").apply { isAccessible = true }

        /** The surface for [root]'s current size: [current] if it still fits, else a new one (and [current] closed). */
        fun of(root: View, current: LiveSurface?, page: PageHost? = null): LiveSurface {
            if (current != null && current.root === root && current.width == root.width && current.height == root.height) return current
            current?.close()
            return LiveSurface(root, root.width, root.height, page)
        }
    }
}
