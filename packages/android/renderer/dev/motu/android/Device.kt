package dev.motu.android

import android.Manifest
import android.app.Activity
import android.app.Application
import android.app.NotificationManager
import android.content.ClipData
import android.content.ClipboardManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.content.pm.ActivityInfo
import android.content.pm.ApplicationInfo
import android.content.pm.PackageInfo
import android.content.pm.PackageManager
import android.graphics.Bitmap
import android.graphics.BitmapFactory
import android.hardware.Sensor
import android.hardware.SensorManager
import android.location.Location
import android.location.LocationManager
import android.media.AudioFormat
import android.media.AudioTrack
import android.net.ConnectivityManager
import android.net.NetworkCapabilities
import android.net.NetworkInfo
import android.net.Uri
import android.os.BatteryManager
import android.os.Build
import android.os.Looper
import android.os.Parcel
import android.os.PowerManager
import android.os.SystemClock
import android.provider.MediaStore
import android.util.Base64
import org.json.JSONArray
import org.json.JSONObject
import org.robolectric.Shadows.shadowOf
import org.robolectric.shadows.SensorEventBuilder
import org.robolectric.shadows.ShadowNetwork
import org.robolectric.shadows.ShadowNetworkCapabilities
import org.robolectric.shadows.ShadowNetworkInfo
import org.robolectric.shadows.ShadowAudioTrack
import org.robolectric.shadows.ShadowSensor
import org.robolectric.shadows.ShadowVibrator
import java.io.ByteArrayOutputStream
import java.nio.ByteBuffer

/**
 * The PHONE around the app: what a device has and does, which the sandbox has none of by itself. The
 * renderer's Android runs in a JVM, so there is no system UI, no other app, no sensor and no network
 * state unless something stands in for them, and an app that asks for any of them gets silence — a
 * share that goes nowhere, a permission request nobody answers, an accelerometer that never moves.
 *
 * Two halves, and both are the device's, never the app's:
 *  - KNOBS — what the device is: the permissions the person gave, where the phone is, how it is held,
 *    which network it is on, its battery, its clipboard, which other apps are installed. Changing one
 *    reaches the app the way the system tells it (a sensor event, a location fix, a broadcast, a
 *    network callback), never by touching the app's state.
 *  - WITNESSES — what the app did with the device: the permissions it asked for, the sensors and
 *    providers it listens to, what it vibrated, copied, notified, and every Intent it handed the
 *    system. Each is a `device` event in the reply's `happened`, in words a person reads.
 *
 * What the SYSTEM would show over the app — the share sheet, a permission dialog, the camera, a file
 * picker, "Open with" — is a [Pending] request: the app is paused (or stopped, under a full-screen
 * app) as on a phone, the page draws the system's UI from the request, and the person's answer comes
 * back here (`app answer`) and reaches the app as the system delivers it: a permission result, an
 * Activity result, the chooser's callback. An app the person "opened" (Mail, Maps) is [outside]: the app is
 * stopped until Back returns to it.
 *
 * The other apps are STAND-INS, generic by name (Mail, Messages, Files, …), installed in the sandbox's
 * package manager with the intent filters their kind of app declares: an Intent resolves, or does not,
 * by Android's own matching, and uninstalling one (a knob) makes the app meet `ActivityNotFoundException`
 * or a `resolveActivity` of null, as on a phone without it.
 */
class Device(private val note: (JSONObject) -> Unit) {
    companion object {
        /** `PackageManager.ACTION_REQUEST_PERMISSIONS`, hidden from apps: what `requestPermissions` starts. */
        const val REQUEST_PERMISSIONS = "android.content.pm.action.REQUEST_PERMISSIONS"
    }

    private val scope = DeviceScope(note)
    private var installed = false

    // The device's parts, each with its own state: the knobs a person sets, the witnesses of what the app did.
    private val permissions = DevicePermissions(scope)
    private val clipboard = DeviceClipboard(scope)
    private val apps = DeviceApps(scope, permissions, clipboard)
    private val sensors = DeviceSensors(scope)
    private val location = DeviceLocation(scope, permissions)
    private val power = DevicePower(scope)
    private val audio = AudioWitness(scope)
    private val vibration = VibrationWitness(scope)
    private val shade = NotificationShade(scope, permissions)

    // ---- what the system is showing over the app

    /**
     * A request the system answers through its own UI, drawn by the page: [json] is what it shows, [stops]
     * whether the app is under a full-screen app (stopped) rather than a sheet or a dialog (paused).
     */
    class Pending(val id: Int, val json: JSONObject, val stops: Boolean, val answer: (JSONObject, Activity) -> Answer)

    /** What an answer does: another request to show, an app the person opened, and what the app is told. */
    class Answer(val next: Pending? = null, val opens: JSONObject? = null, val deliver: ((Activity) -> Unit)? = null)

    var pending: Pending? = null
    /** Another app in front ([opens]); Back returns to the app and delivers [returning]. */
    var outside: JSONObject? = null
    var returning: ((Activity) -> Unit)? = null

    // ---- install: once, before the first Activity, as a phone is set up before an app runs

    fun install() {
        if (installed) return
        installed = true
        shadowOf(scope.context).checkActivities(true)
        apps.install()
        sensors.install()
        location.applyLocation(deliver = false)
        power.install()
        clipboard.install()
        vibration.install()
        audio.install()
        Decoders.install() // MediaCodec's audio decoders, for ExoPlayer and any app that decodes itself
    }

    /** Permissions the person gave before the app was opened (a starting state's: [MotuState]). */
    fun granted(permissions: List<String>) = permissions.forEach { this.permissions.setGrant(it, DevicePermissions.Grant.GRANTED) }

    /** A fresh install: the permissions the person gave are gone; the phone itself stays as it is. */
    fun freshInstall() {
        permissions.reset()
        // An uninstall takes the app's notifications and listeners with it.
        shade.reset()
        sensors.reset()
        location.reset()
    }

    // ---- what the app hands to the system

    /**
     * An Intent no Activity of the app answers. Returns the request the system shows for it, or null when
     * it is only reported (nothing installed shows anything for it).
     */
    fun leaving(intent: Intent, requestCode: Int?): Pending? = apps.leaving(intent, requestCode)

    // ---- observing the app: after each step the app takes

    /** What the app did since the last look. Returns a request the system now shows (a permission dialog), if any. */
    fun observe(activity: Activity?): Pending? {
        if (!installed) return null
        val asked = activity?.let { permissions.request(it) }
        sensors.observe()
        location.observe()
        vibration.observe()
        shade.observe()
        audio.observe()
        return asked
    }

    /** A piece of a file the person picks, sent before the pick's answer names it (see [DeviceApps.upload]). */
    fun upload(m: JSONObject) = apps.upload(m)

    /** The person taps a notification: its content intent is sent, as the shade sends it. */
    fun tapNotification(key: String) = shade.tapNotification(key)

    // ---- knobs

    /** Applies the knobs in [m] (any subset), each reaching the app as the system tells it. */
    fun set(m: JSONObject) {
        m.optJSONObject("permissions")?.let { permissions.set(it) }
        m.optJSONObject("location")?.let { location.set(it) }
        m.optJSONObject("sensors")?.let { sensors.set(it) }
        m.optJSONObject("network")?.let { power.setNetwork(it) }
        m.optJSONObject("battery")?.let { power.setBattery(it) }
        if (m.has("clipboard")) {
            clipboard.set(m.optString("clipboard"), "motu")
            scope.witness("clipboard", "The clipboard now holds “${m.optString("clipboard").take(120)}” (as if copied in another app)")
        }
        m.optJSONObject("apps")?.let { apps.set(it) }
        shadowOf(Looper.getMainLooper()).idle()
    }

    // ---- what the page shows: the knobs' values, and what the app is listening to

    fun state(): JSONObject {
        if (!installed) return JSONObject()
        val o = JSONObject()
        o.put("permissions", permissions.state())
        o.put("location", location.state())
        o.put("sensors", sensors.state())
        o.put("network", power.networkState())
        o.put("battery", power.batteryState())
        o.put("clipboard", clipboard.state())
        o.put("apps", apps.state())
        shade.state(o)
        o.put("vibrator", true)
        o.put("app", scope.appLabel)
        return o
    }
}

/** What every part of the device shares: the app's context, its witness line, and the ids of what the system shows. */
internal class DeviceScope(private val note: (JSONObject) -> Unit) {
    val context: Application get() = org.robolectric.RuntimeEnvironment.getApplication()
    val targetSdk get() = context.applicationInfo.targetSdkVersion
    val appLabel get() = context.applicationInfo.loadLabel(context.packageManager).toString()
    private var ids = 0

    fun nextId() = ++ids

    /** Says what the app did with the device: a `device` event in the reply's `happened`, in words a person reads. */
    fun witness(service: String, text: String, level: String = "info", extra: JSONObject? = null) {
        val e = extra ?: JSONObject()
        note(e.put("kind", "device").put("service", service).put("text", text).put("level", level))
    }
}
