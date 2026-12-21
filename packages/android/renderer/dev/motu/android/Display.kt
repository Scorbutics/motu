package dev.motu.android

import android.app.Activity
import android.content.Context
import android.content.ContextWrapper
import android.content.pm.ActivityInfo
import android.content.res.Configuration
import android.view.View
import androidx.test.core.app.ApplicationProvider
import org.json.JSONObject
import org.robolectric.RuntimeEnvironment

/**
 * The DEVICE's display (NRP `display`): rotate it, resize it — through the mechanism a device has, a
 * configuration change; nothing here lays anything out.
 *
 * `RuntimeEnvironment.setQualifiers` gives the sandbox a new display and system configuration (size in
 * dp, orientation; density and everything else unchanged). Then each running Activity takes the change
 * as Android delivers it:
 *
 *  - the APP's Activities (app mode) through `ActivityController.configurationChange` — an Activity that
 *    does not declare the change in its `configChanges` is RECREATED (its state saved and restored, its
 *    ViewModels kept), one that does gets `onConfigurationChanged`; exactly the device's rule;
 *  - the window the regions' screens are composed in (the test host's Activity) DECLARES the change
 *    (`configChanges`: orientation, screen size and layout), as a Compose app's manifest commonly does,
 *    so Android delivers it in place — the window relaid at the new size, the islands recomposed with
 *    their state. Undeclared, Android relaunches it, and every island composed in it would be gone.
 *
 * The display is the device's, so every page on this renderer sees it; [reset] (`{reset: true}`) brings
 * back the one the renderer was configured with, which is what a page that names no display asks for.
 */
class Display(private val app: () -> AppMode) {
    private val context get() = ApplicationProvider.getApplicationContext<android.app.Application>()
    private val configured by lazy { context.resources.configuration.let { it.screenWidthDp to it.screenHeightDp } }

    init { configured }

    /** `{width?, height?}` in dp, or `{reset: true}`. Returns the display as it now is. */
    fun change(m: JSONObject, host: View?): JSONObject {
        val now = context.resources.configuration
        val (w, h) = if (m.optBoolean("reset", false)) configured
            else m.optInt("width", now.screenWidthDp) to m.optInt("height", now.screenHeightDp)
        if (w !in MIN..MAX || h !in MIN..MAX) throw Contradicted("display ${w}x${h} dp: each side between $MIN and $MAX dp")
        if (w != now.screenWidthDp || h != now.screenHeightDp) {
            host?.let { activityOf(it.context) }?.let { declaresTheChange(it) }
            RuntimeEnvironment.setQualifiers("+w${w}dp-h${h}dp-${if (w > h) "land" else "port"}")
            val config = Configuration(context.resources.configuration)
            app().configurationChanged(config)
        }
        return describe()
    }

    fun describe(): JSONObject {
        val c = context.resources.configuration
        return JSONObject().put("width", c.screenWidthDp).put("height", c.screenHeightDp)
            .put("orientation", if (c.orientation == Configuration.ORIENTATION_LANDSCAPE) "landscape" else "portrait")
            .put("density", context.resources.displayMetrics.density.toDouble())
    }

    /**
     * The host Activity declares what it handles, as a manifest's `android:configChanges` does — so the
     * change reaches it in place (onConfigurationChanged) instead of relaunching it.
     */
    private fun declaresTheChange(activity: Activity) {
        val handled = ActivityInfo.CONFIG_ORIENTATION or ActivityInfo.CONFIG_SCREEN_SIZE or
            ActivityInfo.CONFIG_SMALLEST_SCREEN_SIZE or ActivityInfo.CONFIG_SCREEN_LAYOUT
        val pm = context.packageManager
        @Suppress("DEPRECATION") val info = pm.getActivityInfo(activity.componentName, 0)
        if (info.configChanges and handled == handled) return
        info.configChanges = info.configChanges or handled
        org.robolectric.Shadows.shadowOf(pm).addOrUpdateActivity(info)
        (activityInfo.get(activity) as ActivityInfo?)?.let { it.configChanges = it.configChanges or handled }
    }

    private fun activityOf(c: Context): Activity? = when (c) {
        is Activity -> c
        is ContextWrapper -> activityOf(c.baseContext)
        else -> null
    }

    private companion object {
        const val MIN = 120
        const val MAX = 4000
        val activityInfo = Activity::class.java.getDeclaredField("mActivityInfo").apply { isAccessible = true }
    }
}
