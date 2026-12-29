package dev.motu.android

import android.graphics.Bitmap
import android.graphics.Canvas
import android.graphics.PixelFormat
import android.graphics.Rect
import android.media.ImageReader
import android.view.Surface
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.View
import android.view.ViewTreeObserver
import java.nio.ByteBuffer
import java.util.WeakHashMap
import org.robolectric.annotation.Implementation
import org.robolectric.annotation.Implements
import org.robolectric.shadows.ShadowView
import org.robolectric.util.reflector.Direct
import org.robolectric.util.reflector.ForType
import org.robolectric.util.reflector.Reflector.reflector

/**
 * A SurfaceView's surface, given by the renderer as a device's compositor gives it.
 *
 * On a device the window manager hands a SurfaceView a buffer queue of its own (a child
 * SurfaceControl and a BLAST queue); the view's real `updateSurface()` then tells its holder's
 * callbacks, and the system compositor draws the queue's latest buffer under the window, which
 * punches a hole where the view is. The sandbox has no window manager, no SurfaceControl and no
 * compositor, so Robolectric's own shadow replaces the holder with a fake whose Surface is never valid.
 *
 * Here the SurfaceView keeps its REAL holder: its own callbacks, `getSurface()`, `lockCanvas()`. The
 * renderer plays the system's part only: each attached, shown SurfaceView gets an [ImageReader]
 * whose producer becomes the view's own `mSurface` (`Surface.transferFrom`, what `copyFrom` does with
 * a BLAST queue); its callbacks hear created / changed / redraw-needed; the view's real
 * `performDrawFinished()` then makes its own `draw()` punch the hole. [drawUnder] / [drawOver] put the
 * queue's latest buffer where the compositor would, scaled to the view as a fixed-size buffer is.
 * Detaching or hiding goes through the view's own `notifySurfaceDestroyed()` and `releaseSurfaces()`.
 *
 * A page that composites layers itself ([PageHost.layers]) is the compositor: each buffer goes to it as it is
 * posted, on the producer's thread, and the window's frames keep the hole. A producer's frames then reach the
 * page without waiting for a frame of the app's views, as on a device, where a game's GL thread never waits
 * for the UI thread; the window is drawn again only when its views change. [placed] says where each layer goes.
 */
object SurfaceLayers {
    /** The page the renderer runs in, when there is one (set by the renderer before it composes a window). */
    @Volatile var page: PageHost? = null
    /** Whether [page] composites layers: asked once, when the first layer is made with a page. */
    private var composites: Boolean? = null
    private fun pageComposites(): Boolean {
        val p = page ?: return false
        return composites ?: p.layers().also { composites = it }
    }
    private var ids = 0

    private class Layer(val view: SurfaceView, val reader: ImageReader, val id: Int, val direct: Boolean) {
        /** The latest buffer. Never written again while it is this, or [drawn]. */
        var bitmap: Bitmap? = null
        /** What the last recorded frame shows: rastered after [draw] has returned, so its pixels must stay. */
        var drawn: Bitmap? = null
        private val pool = ArrayList<Bitmap>(3)
        fun spare(w: Int, h: Int): Bitmap = synchronized(this) {
            pool.removeAll { it.width != w || it.height != h }
            pool.firstOrNull { it !== bitmap && it !== drawn }
                ?: Bitmap.createBitmap(w, h, Bitmap.Config.ARGB_8888).also { pool.add(it) }
        }
        var row: ByteArray? = null
        val fresh = java.util.concurrent.atomic.AtomicBoolean()
        fun close() { reader.setOnImageAvailableListener(null, null); synchronized(this) { reader.close(); bitmap?.recycle(); bitmap = null } }
    }

    private val layers = WeakHashMap<SurfaceView, Layer>()

    private fun field(name: String) = SurfaceView::class.java.getDeclaredField(name).apply { isAccessible = true }
    private fun method(name: String, vararg types: Class<*>) = SurfaceView::class.java.getDeclaredMethod(name, *types).apply { isAccessible = true }
    private val mSurface = field("mSurface")
    private val mSurfaceHolder = field("mSurfaceHolder")
    private val mRequestedWidth = field("mRequestedWidth")
    private val mRequestedHeight = field("mRequestedHeight")
    private val mRequestedFormat = field("mRequestedFormat")
    private val mFormat = field("mFormat")
    private val mSurfaceWidth = field("mSurfaceWidth")
    private val mSurfaceHeight = field("mSurfaceHeight")
    private val mSurfaceFrame = field("mSurfaceFrame")
    private val mDrawingStopped = field("mDrawingStopped")
    private val mSurfaceControl = field("mSurfaceControl")
    private val getSurfaceCallbacks = method("getSurfaceCallbacks")
    private val isAboveParent = method("isAboveParent")
    private val performDrawFinished = method("performDrawFinished")
    private val notifySurfaceDestroyed = method("notifySurfaceDestroyed")
    private val releaseSurfaces = method("releaseSurfaces", Boolean::class.javaPrimitiveType!!)

    private val transferFrom = Surface::class.java.getMethod("transferFrom", Surface::class.java) // hidden from the SDK

    private fun surfaceOf(v: SurfaceView) = mSurface.get(v) as Surface

    /** The buffer size a SurfaceView's queue has: `setFixedSize`, else the view's own (as `updateSurface` decides). */
    private fun bufferSize(v: SurfaceView): Pair<Int, Int> {
        val w = (mRequestedWidth.get(v) as Int).takeIf { it > 0 } ?: v.width
        val h = (mRequestedHeight.get(v) as Int).takeIf { it > 0 } ?: v.height
        return w to h
    }

    /** The size of [surface]'s queue when it is a SurfaceView's this renderer gave one; null otherwise. */
    fun size(surface: Surface): IntArray? = synchronized(layers) {
        layers.values.firstOrNull { surfaceOf(it.view) === surface }?.let { intArrayOf(it.reader.width, it.reader.height) }
    }

    /**
     * Before each traversal draws (the view's own pre-draw listener does the same on a device): give
     * [view] its queue, resize it, or take it away.
     */
    fun update(view: SurfaceView) {
        val (w, h) = bufferSize(view)
        val wanted = view.isAttachedToWindow && view.isShown && w > 0 && h > 0
        val layer = synchronized(layers) { layers[view] }
        val surface = surfaceOf(view)
        if (!wanted) {
            if (layer != null || surface.isValid) destroy(view)
            return
        }
        if (layer != null && surface.isValid && layer.reader.width == w && layer.reader.height == h) return
        val created = layer == null || !surface.isValid
        // A new queue: the view's own Surface object now produces into it (what copyFrom(BLAST) does).
        val reader = ImageReader.newInstance(w, h, PixelFormat.RGBA_8888, 3)
        transferFrom.invoke(surface, reader.surface)
        val next = Layer(view, reader, synchronized(layers) { ++ids }, pageComposites())
        reader.setOnImageAvailableListener({ take(next) }, handler)
        synchronized(layers) { layers.put(view, next)?.close() }
        mSurfaceWidth.setInt(view, w)
        mSurfaceHeight.setInt(view, h)
        (mSurfaceFrame.get(view) as Rect).set(0, 0, w, h)
        val format = mRequestedFormat.getInt(view)
        mFormat.setInt(view, format)
        mDrawingStopped.setBoolean(view, false)
        // The holder's lockCanvas draws only while the view has a SurfaceControl, as on a device.
        if (mSurfaceControl.get(view) == null) mSurfaceControl.set(view, surfaceControl(view))
        val holder = mSurfaceHolder.get(view) as SurfaceHolder
        @Suppress("UNCHECKED_CAST")
        val callbacks = getSurfaceCallbacks.invoke(view) as Array<SurfaceHolder.Callback>
        if (created) callbacks.forEach { it.surfaceCreated(holder) }
        callbacks.forEach { it.surfaceChanged(holder, format, w, h) }
        callbacks.forEach { (it as? SurfaceHolder.Callback2)?.surfaceRedrawNeeded(holder) }
        performDrawFinished.invoke(view)
        view.invalidate()
    }

    private fun surfaceControl(view: SurfaceView): Any? = try {
        val builder = Class.forName("android.view.SurfaceControl\$Builder").getConstructor().newInstance()
        builder.javaClass.getMethod("setName", String::class.java).invoke(builder, "motu:${view.javaClass.simpleName}")
        builder.javaClass.getMethod("build").invoke(builder)
    } catch (e: ReflectiveOperationException) { null }

    /** The view's own teardown: its callbacks hear destroyed, its surface and controls are released. */
    fun destroy(view: SurfaceView) {
        try {
            notifySurfaceDestroyed.invoke(view)
            releaseSurfaces.invoke(view, false)
        } catch (e: ReflectiveOperationException) {
            android.util.Log.w("motu-surface", "releasing ${view.javaClass.name}: ${e.cause ?: e}")
        }
        synchronized(layers) { layers.remove(view) }?.close()
    }

    /** The SurfaceViews with a queue in the window whose root view is [root]. */
    private fun of(root: View): List<Layer> = synchronized(layers) { layers.values.filter { it.view.rootView === root } }

    /**
     * A native producer's whole frame for [surface] (ANativeWindow_unlockAndPost, an EGL window's swap), in a Bitmap's own byte
     * order: queued as [take] queues a buffer, without a canvas, hwui and the reader in between. Its size need not be the
     * queue's (an EGL surface keeps the size it was made with when its view is given another, on a phone turned round):
     * it is scaled to the view, as Android's compositor scales a buffer. False when [surface] is no queue of this renderer's.
     */
    fun post(surface: Surface, pixels: java.nio.ByteBuffer, width: Int, height: Int): Boolean {
        val layer = synchronized(layers) { layers.values.firstOrNull { surfaceOf(it.view) === surface } } ?: return false
        if (!surface.isValid) return false
        if (layer.direct) { page?.layer(layer.id, width, height, pixels.duplicate(), opaque(layer.view)); return true }
        val next = layer.spare(width, height)
        next.copyPixelsFromBuffer(pixels)
        synchronized(layer) { layer.bitmap = next }
        layer.fresh.set(true)
        return true
    }

    /** Whether [view]'s queue has no alpha: its format (`setFormat`, PixelFormat.OPAQUE by default) is one without. */
    private fun opaque(view: SurfaceView): Boolean = when (mFormat.getInt(view)) {
        PixelFormat.OPAQUE, PixelFormat.RGBX_8888, PixelFormat.RGB_888, PixelFormat.RGB_565 -> true
        else -> false
    }

    /** The last buffer latched from [view]'s queue. */
    fun latest(view: SurfaceView): Bitmap? = synchronized(layers) { layers[view] }?.bitmap

    fun any(root: View): Boolean = of(root).isNotEmpty()

    /**
     * The layers the page composites, for a tick's reply: each one's id, its place in the window (x, y, width, height, in
     * the window's pixels) and whether it goes over the window (`setZOrderOnTop`) or under it, in its hole. Null when none.
     */
    fun placed(root: View): org.json.JSONArray? {
        val direct = of(root).filter { it.direct }
        if (direct.isEmpty()) return null
        val at = IntArray(2)
        val out = org.json.JSONArray()
        for (layer in direct) {
            layer.view.getLocationInWindow(at)
            out.put(org.json.JSONObject().put("id", layer.id).put("x", at[0]).put("y", at[1])
                .put("width", layer.view.width).put("height", layer.view.height).put("above", isAboveParent.invoke(layer.view) as Boolean))
        }
        return out
    }

    /**
     * Whether a queue of [root]'s window received a buffer since the last call (the screen changed).
     * Buffers are taken as they arrive, on the compositor's own thread: a producer never waits on a
     * frame being drawn, as on a device, and the sandbox's reader is never asked for an image it does
     * not have (it would wait for one forever).
     */
    fun latch(root: View): Boolean = of(root).fold(false) { any, layer -> layer.fresh.getAndSet(false) || any }

    private val thread by lazy { android.os.HandlerThread("motu-compositor").apply { start() } }
    private val handler by lazy { android.os.Handler(thread.looper) }

    private fun take(layer: Layer) {
        val image = try { layer.reader.acquireNextImage() } catch (e: IllegalStateException) { null } ?: return
        try {
            val plane = image.planes[0]
            val w = image.width
            val h = image.height
            val buffer = plane.buffer
            val packed = if (plane.rowStride == w * 4) buffer else {
                val bytes = layer.row?.takeIf { it.size == w * h * 4 } ?: ByteArray(w * h * 4).also { layer.row = it }
                for (y in 0 until h) { buffer.position(y * plane.rowStride); buffer.get(bytes, y * w * 4, w * 4) }
                ByteBuffer.wrap(bytes)
            }
            if (layer.direct) { page?.layer(layer.id, w, h, packed.duplicate().also { it.rewind() }, opaque(layer.view)); return }
            val next = layer.spare(w, h)
            next.copyPixelsFromBuffer(packed)
            synchronized(layer) { layer.bitmap = next }
            layer.fresh.set(true)
        } finally {
            image.close()
        }
    }

    /** The layers the compositor puts under [root]'s window (the window shows them through its holes). */
    fun drawUnder(root: View, canvas: Canvas) = draw(root, canvas, above = false)

    /** The layers over the window (`setZOrderOnTop`, `setZOrderMediaOverlay`). */
    fun drawOver(root: View, canvas: Canvas) = draw(root, canvas, above = true)

    private fun draw(root: View, canvas: Canvas, above: Boolean) {
        val at = IntArray(2)
        for (layer in of(root)) {
            if (layer.direct || (isAboveParent.invoke(layer.view) as Boolean) != above) continue
            layer.view.getLocationInWindow(at)
            val dst = Rect(at[0], at[1], at[0] + layer.view.width, at[1] + layer.view.height)
            synchronized(layer) { layer.bitmap?.let { layer.drawn = it; canvas.drawBitmap(it, null, dst, null) } }
        }
    }
}

/**
 * SurfaceView with its own holder: Robolectric's shadow swaps in a fake one and skips attaching.
 * Attaching stays skipped (the real one wires `ViewRootImpl` surface callbacks the sandbox's window
 * cannot answer), and in its place the view's pre-draw does what the window manager would: [SurfaceLayers].
 */
@Implements(SurfaceView::class)
class LayerSurfaceView : ShadowView() {
    @org.robolectric.annotation.RealObject private lateinit var view: SurfaceView
    private var listener: ViewTreeObserver.OnPreDrawListener? = null

    @Implementation
    protected fun onAttachedToWindow() {
        reflector(ViewDirect::class.java, view).onAttachedToWindow()
        val l = ViewTreeObserver.OnPreDrawListener { SurfaceLayers.update(view); true }
        listener = l
        view.viewTreeObserver.addOnPreDrawListener(l)
    }

    @Implementation
    protected fun onDetachedFromWindow() {
        listener?.let { view.viewTreeObserver.removeOnPreDrawListener(it) }
        listener = null
        reflector(SurfaceViewDirect::class.java, view).onDetachedFromWindow()
        SurfaceLayers.destroy(view)
    }

    @ForType(View::class)
    private interface ViewDirect {
        @Direct fun onAttachedToWindow()
    }

    @ForType(SurfaceView::class)
    private interface SurfaceViewDirect {
        @Direct fun onDetachedFromWindow()
    }
}

/**
 * A Surface's software Canvas is its hardware one. The sandbox's native runtime locks a buffer for
 * `lockCanvas` but binds the Canvas to nothing (0×0: every draw is lost), while `lockHardwareCanvas`
 * records into the same Surface through hwui, as the live window does. Both are posted by the
 * Surface's own `unlockCanvasAndPost`. What differs from a device: a locked software canvas starts
 * from the previous frame's pixels; this one starts cleared, so a producer that redraws only its
 * dirty rectangle loses the rest.
 */
@Implements(value = Surface::class, minSdk = 26, isInAndroidSdk = false, callNativeMethodsByDefault = true) // as the native shadow it extends
class CanvasSurface : org.robolectric.shadows.ShadowNativeSurface() {
    @org.robolectric.annotation.RealObject private lateinit var surface: Surface

    @Implementation
    protected fun lockCanvas(@Suppress("UNUSED_PARAMETER") dirty: Rect?): Canvas = surface.lockHardwareCanvas()
}
