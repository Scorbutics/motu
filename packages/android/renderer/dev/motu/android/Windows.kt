package dev.motu.android

import android.graphics.Region
import android.view.View
import android.view.ViewTreeObserver
import android.view.WindowManager

/**
 * The app's OTHER windows over the one the device shows: a dialog (an AlertDialog, a Compose Dialog), a
 * popup (an overflow menu, a Spinner's list, a Compose DropdownMenu). Each is a window of its own, as on
 * a device, so drawing or touching only the Activity's window showed none of them.
 *
 * Read from the framework's own registry (WindowManagerGlobal, every window added, in z-order) — what
 * the window manager composites. The windows over [base] are those added after it, up to the next
 * Activity's window (an Activity started later is the device's new base, not a popup over this one).
 * A window's place is where the window manager laid it out, read back from its root view.
 */
object Windows {
    class Win(val root: View, val params: WindowManager.LayoutParams, val x: Int, val y: Int) {
        val width get() = root.width
        val height get() = root.height
        private val flags get() = params.flags
        /**
         * Takes every touch, inside or not (a dialog): what is under it is not reachable. A window that takes no
         * focus (a text selection's toolbar and handles) is never modal, whatever its other flags (LayoutParams.isModal).
         */
        val touchModal get() = flags and WindowManager.LayoutParams.FLAG_NOT_TOUCH_MODAL == 0 &&
            flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE == 0 &&
            flags and WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE == 0
        val watchesOutside get() = flags and WindowManager.LayoutParams.FLAG_WATCH_OUTSIDE_TOUCH != 0
        val focusable get() = flags and WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE == 0
        val dim: Float get() = if (flags and WindowManager.LayoutParams.FLAG_DIM_BEHIND != 0) params.dimAmount else 0f
        /**
         * Is px,py on the window, where it takes touches: a window larger than what it shows (the selection
         * toolbar, sized for its overflow menu too) says which part that is, and the rest lets them through.
         */
        fun contains(px: Float, py: Float): Boolean {
            if (px < x || py < y || px >= x + width || py >= y + height) return false
            return touchable(root)?.contains((px - x).toInt(), (py - y).toInt()) ?: true
        }
    }

    private val insetsInfo by lazy { Class.forName("android.view.ViewTreeObserver\$InternalInsetsInfo") }
    private val hasInsets by lazy { ViewTreeObserver::class.java.getDeclaredMethod("hasComputeInternalInsetsListeners").apply { isAccessible = true } }
    private val computeInsets by lazy {
        ViewTreeObserver::class.java.getDeclaredMethod("dispatchOnComputeInternalInsets", insetsInfo).apply { isAccessible = true }
    }

    /** The region [root]'s window declared touchable (its OnComputeInternalInsetsListener), or null: all of it. */
    private fun touchable(root: View): Region? {
        val observer = root.viewTreeObserver
        if (hasInsets.invoke(observer) != true) return null
        val info = insetsInfo.getDeclaredConstructor().apply { isAccessible = true }.newInstance()
        computeInsets.invoke(observer, info)
        val kind = insetsInfo.getDeclaredField("mTouchableInsets").apply { isAccessible = true }.getInt(info)
        if (kind != TOUCHABLE_INSETS_REGION) return null
        return insetsInfo.getDeclaredField("touchableRegion").apply { isAccessible = true }.get(info) as Region
    }
    private const val TOUCHABLE_INSETS_REGION = 3

    private val global by lazy {
        Class.forName("android.view.WindowManagerGlobal").getMethod("getInstance").invoke(null)
    }
    private val viewsField by lazy {
        Class.forName("android.view.WindowManagerGlobal").getDeclaredField("mViews").apply { isAccessible = true }
    }
    private val paramsField by lazy {
        Class.forName("android.view.WindowManagerGlobal").getDeclaredField("mParams").apply { isAccessible = true }
    }

    /** The windows drawn over [base]'s window, bottom to top, each laid out and shown. */
    fun above(base: View): List<Win> {
        val root = base.rootView
        @Suppress("UNCHECKED_CAST") val views = (viewsField.get(global) as List<View>).toList()
        @Suppress("UNCHECKED_CAST") val params = (paramsField.get(global) as List<WindowManager.LayoutParams>).toList()
        val at = views.indexOf(root)
        if (at < 0) return emptyList()
        val origin = IntArray(2).also { root.getLocationOnScreen(it) }
        val out = ArrayList<Win>()
        for (i in at + 1 until minOf(views.size, params.size)) {
            val p = params[i]
            if (p.type == WindowManager.LayoutParams.TYPE_BASE_APPLICATION) break // the next Activity
            val v = views[i]
            if (!v.isAttachedToWindow || v.visibility != View.VISIBLE || v.width <= 0 || v.height <= 0) continue
            val loc = IntArray(2).also { v.getLocationOnScreen(it) }
            out += Win(v, p, loc[0] - origin[0], loc[1] - origin[1])
        }
        return out
    }

    /**
     * Where a finger going down at x,y (base window px) lands, as the window manager decides it: the top
     * window under it; above that, a touch-modal window (a dialog) takes it even outside its bounds — how
     * a tap outside a dialog reaches it to cancel it. Windows above the target that watch outside
     * touches (a popup menu) are told (ACTION_OUTSIDE) by the caller. Null: the base window.
     */
    fun touchTarget(base: View, x: Float, y: Float): Pair<Win?, List<Win>> {
        val watchers = ArrayList<Win>()
        for (w in above(base).asReversed()) {
            if (w.params.flags and WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE != 0) continue
            if (w.contains(x, y) || w.touchModal) return w to watchers
            if (w.watchesOutside) watchers += w
        }
        return null to watchers
    }

    /**
     * Back offered to what [activity]'s window shows, before the Activity: true when a view took it. A field with
     * text selected only lets go of the selection, as on a device; the screen is left by the next Back. The
     * views see the key before the keyboard does, then as any key — which an app that opted into the predictive
     * back gesture does not get on a device either.
     */
    fun backInViews(activity: android.app.Activity): Boolean {
        val root = activity.window.decorView.rootView
        val t = android.os.SystemClock.uptimeMillis()
        val keys = listOf(android.view.KeyEvent.ACTION_DOWN, android.view.KeyEvent.ACTION_UP)
            .map { android.view.KeyEvent(t, t, it, android.view.KeyEvent.KEYCODE_BACK, 0) }
        if (keys.map { root.dispatchKeyEventPreIme(it) }.any { it }) return true
        val gesture = runCatching {
            Class.forName("android.window.WindowOnBackInvokedDispatcher")
                .getMethod("isOnBackInvokedCallbackEnabled", android.content.Context::class.java).invoke(null, activity) == true
        }.getOrDefault(false)
        // The views alone (superDispatch): the Activity's own answer to Back is the caller's.
        return !gesture && keys.map { activity.window.superDispatchKeyEvent(it) }.any { it }
    }

    /** The window keys go to: the top focusable one over [base], else the base. */
    fun focused(base: View): View = above(base).lastOrNull { it.focusable }?.root ?: base.rootView

    /**
     * Gives or takes a window's FOCUS, as the window manager does for the top window: what a text field's
     * cursor (a View's Editor, Compose's `isWindowFocused`) waits for before it is drawn at all.
     */
    fun windowFocus(root: View, has: Boolean) {
        if (!root.isAttachedToWindow || root.hasWindowFocus() == has) return
        val viewRoot = try { View::class.java.getMethod("getViewRootImpl").invoke(root) } catch (e: Throwable) { null } ?: return
        org.robolectric.shadow.api.Shadow.extract<org.robolectric.shadows.ShadowViewRootImpl>(viewRoot).callWindowFocusChanged(has)
    }
}
