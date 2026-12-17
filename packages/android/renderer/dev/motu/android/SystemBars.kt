package dev.motu.android

import android.app.Activity
import android.os.Build
import android.view.View
import android.view.WindowInsets
import android.view.WindowInsetsController
import org.json.JSONObject

/**
 * The phone's status bar and gesture bar, while the app is in front.
 *
 * They are Robolectric's own (`SystemUi`): a real status bar and a gestural navigation bar on the display,
 * whose insets reach every window through the window session, as the window manager sends them. So what
 * an app does with them is the app's — Android lays it out: Settle pads its content clear of them; an app
 * that targets SDK 35 and ignores insets is drawn edge to edge, under them, as on a phone. Nothing here
 * lays anything out.
 *
 * The page DRAWS the bars over the frame, from [describe]: where they are, whether the app hid them, and
 * the icon colour the app asked for (`APPEARANCE_LIGHT_STATUS_BARS`) — dark icons on a light app only if
 * it said so, as a phone does. Islands shown alone get no bars: they are not the phone's screen.
 *
 * `SystemUi` is package-private in Robolectric 4.18, hence the reflection.
 */
object SystemBars {
    private val cls by lazy { Class.forName("org.robolectric.shadows.SystemUi") }
    private fun method(name: String, vararg types: Class<*>) = cls.getMethod(name, *types).apply { isAccessible = true }
    private fun ui(): Any = method("systemUiForDefaultDisplay").invoke(null)
    private fun constant(name: String): Any = cls.getField(name).apply { isAccessible = true }.get(null)
    private var on: Boolean? = null

    /** The bars on (the app in front) or off (islands alone). Every window is told, as on a phone. */
    fun show(shown: Boolean) {
        if (on == shown) return
        val status = cls.getMethod("getStatusBarBehavior").returnType
        val nav = cls.getMethod("getNavigationBarBehavior").returnType
        method("setBehavior", status, nav).invoke(
            ui(),
            constant(if (shown) "STANDARD_STATUS_BAR" else "NO_STATUS_BAR"),
            constant(if (shown) "GESTURAL_NAVIGATION" else "NO_NAVIGATION_BAR"),
        )
        on = shown
    }

    /**
     * The window manager's part Robolectric leaves out: a GESTURE bar's inset source carries
     * `FLAG_SUPPRESS_SCRIM`, so an app's window draws no contrast scrim behind it (it does behind three
     * buttons). Without it every edge-to-edge window drew a faint band over its bottom 24 dp that the
     * phone does not. Each window is marked once, then told (a resize), as the window manager would.
     * Called before every settle: a window opened by the last step gets it before its frame is taken.
     */
    fun sync() {
        if (on != true) return
        val shadow = org.robolectric.shadow.api.Shadow.extract<Any>(windowManagerGlobal.invoke(null))
        val delegate = delegateField.get(shadow) ?: return
        @Suppress("UNCHECKED_CAST") val windows = windowsField.get(delegate) as Map<Any, Any>
        for ((window, info) in windows.toList()) {
            val state = insetsStateField.get(info)
            var changed = false
            for (i in 0 until sourceSize.invoke(state) as Int) {
                val source = sourceAt.invoke(state, i)
                if (sourceType.invoke(source) as Int != WindowInsets.Type.navigationBars()) continue
                val flags = sourceFlags.invoke(source) as Int
                if (flags and SUPPRESS_SCRIM == 0) { setSourceFlags.invoke(source, flags or SUPPRESS_SCRIM); changed = true }
            }
            if (changed) notifyResize.invoke(null, window)
        }
    }
    private const val SUPPRESS_SCRIM = 1 // InsetsSource.FLAG_SUPPRESS_SCRIM
    private val windowManagerGlobal by lazy { Class.forName("android.view.WindowManagerGlobal").getMethod("getInstance") }
    private val wmgShadow by lazy { Class.forName("org.robolectric.shadows.ShadowWindowManagerGlobal") }
    private val delegateField by lazy { wmgShadow.getDeclaredField("windowSessionDelegate").apply { isAccessible = true } }
    private val windowsField by lazy {
        Class.forName("org.robolectric.shadows.ShadowWindowManagerGlobal\$WindowSessionDelegate").getDeclaredField("windows").apply { isAccessible = true }
    }
    private val insetsStateField by lazy {
        Class.forName("org.robolectric.shadows.ShadowWindowManagerGlobal\$WindowInfo").getDeclaredField("insetsState").apply { isAccessible = true }
    }
    private val notifyResize by lazy {
        wmgShadow.getDeclaredMethod("notifyResize", Class.forName("android.view.IWindow")).apply { isAccessible = true }
    }
    private val stateCls by lazy { Class.forName("android.view.InsetsState") }
    private val sourceSize by lazy { stateCls.getMethod("sourceSize") }
    private val sourceAt by lazy { stateCls.getMethod("sourceAt", Int::class.javaPrimitiveType) }
    private val sourceCls by lazy { Class.forName("android.view.InsetsSource") }
    private val sourceType by lazy { sourceCls.getMethod("getType") }
    private val sourceFlags by lazy { sourceCls.getMethod("getFlags") }
    private val setSourceFlags by lazy { sourceCls.getMethod("setFlags", Int::class.javaPrimitiveType) }

    /** What the page draws: each bar's height (base px) and visibility as the app's window sees them. */
    fun describe(activity: Activity?): JSONObject? {
        if (on != true || activity == null) return null
        val decor: View = activity.window.decorView
        val insets = decor.rootWindowInsets
        fun bar(type: Int): JSONObject {
            // The size the app's window is told, whatever the bar's visibility: what a phone gives it.
            val given = insets?.getInsetsIgnoringVisibility(type)
            val height = given?.let { maxOf(it.top, it.bottom) } ?: 0
            return JSONObject().put("height", height).put("visible", insets?.isVisible(type) ?: true)
        }
        val appearance = if (Build.VERSION.SDK_INT >= 30) activity.window.insetsController?.systemBarsAppearance ?: 0 else 0
        return JSONObject()
            .put("status", bar(WindowInsets.Type.statusBars())
                .put("light", appearance and WindowInsetsController.APPEARANCE_LIGHT_STATUS_BARS != 0))
            .put("navigation", bar(WindowInsets.Type.navigationBars())
                .put("light", appearance and WindowInsetsController.APPEARANCE_LIGHT_NAVIGATION_BARS != 0)
                .put("mode", "gestural"))
    }
}
