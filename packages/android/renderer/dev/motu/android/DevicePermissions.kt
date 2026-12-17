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
import dev.motu.android.Device.Answer
import dev.motu.android.Device.Pending

/**
 * The permissions the person gave: what each runtime permission is (never asked, granted, once,
 * refused, refused for good), and the system's dialogs for an app's request, one group at a time.
 */
internal class DevicePermissions(private val scope: DeviceScope) {
    private val context get() = scope.context
    private fun witness(service: String, text: String, level: String = "info", extra: JSONObject? = null) = scope.witness(service, text, level, extra)
    private val targetSdk get() = scope.targetSdk
    private val appLabel get() = scope.appLabel

    enum class Grant { NOT_ASKED, GRANTED, ONE_TIME, DENIED, DENIED_FOREVER }
    private val grants = HashMap<String, Grant>()

    private val groups = linkedMapOf(
        "location" to listOf(Manifest.permission.ACCESS_FINE_LOCATION, Manifest.permission.ACCESS_COARSE_LOCATION, Manifest.permission.ACCESS_BACKGROUND_LOCATION),
        "camera" to listOf(Manifest.permission.CAMERA),
        "microphone" to listOf(Manifest.permission.RECORD_AUDIO),
        "contacts" to listOf(Manifest.permission.READ_CONTACTS, Manifest.permission.WRITE_CONTACTS, Manifest.permission.GET_ACCOUNTS),
        "calendar" to listOf(Manifest.permission.READ_CALENDAR, Manifest.permission.WRITE_CALENDAR),
        "phone" to listOf(Manifest.permission.READ_PHONE_STATE, Manifest.permission.CALL_PHONE, Manifest.permission.READ_CALL_LOG,
            Manifest.permission.WRITE_CALL_LOG, Manifest.permission.ANSWER_PHONE_CALLS, Manifest.permission.READ_PHONE_NUMBERS),
        "sms" to listOf(Manifest.permission.SEND_SMS, Manifest.permission.RECEIVE_SMS, Manifest.permission.READ_SMS, Manifest.permission.RECEIVE_MMS),
        "media" to listOf(Manifest.permission.READ_MEDIA_IMAGES, Manifest.permission.READ_MEDIA_VIDEO, Manifest.permission.READ_MEDIA_AUDIO,
            Manifest.permission.READ_EXTERNAL_STORAGE, Manifest.permission.WRITE_EXTERNAL_STORAGE),
        "sensors" to listOf(Manifest.permission.BODY_SENSORS),
        "activity" to listOf(Manifest.permission.ACTIVITY_RECOGNITION),
        "nearby" to listOf(Manifest.permission.BLUETOOTH_SCAN, Manifest.permission.BLUETOOTH_CONNECT, Manifest.permission.BLUETOOTH_ADVERTISE,
            Manifest.permission.NEARBY_WIFI_DEVICES),
        "notifications" to listOf(Manifest.permission.POST_NOTIFICATIONS),
    )
    /** Android's question for each group, in its own words. */
    private val questions = mapOf(
        "location" to "access this device's location", "camera" to "take pictures and record video", "microphone" to "record audio",
        "contacts" to "access your contacts", "calendar" to "access your calendar", "phone" to "make and manage phone calls",
        "sms" to "send and view SMS messages", "media" to "access photos and videos on this device",
        "sensors" to "access sensor data about your vital signs", "activity" to "access your physical activity",
        "nearby" to "find, connect to, and determine the relative position of nearby devices", "notifications" to "send you notifications",
    )
    fun groupOf(p: String) = groups.entries.firstOrNull { p in it.value }?.key

    val manifest: List<String> by lazy {
        @Suppress("DEPRECATION")
        context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS).requestedPermissions?.toList() ?: emptyList()
    }
    /** The runtime ("dangerous") permissions the app's manifest asks for: the ones a person grants. */
    fun requested() = manifest.filter { groupOf(it) != null }

    fun grantOf(p: String) = grants[p] ?: Grant.NOT_ASKED
    fun isGranted(p: String) = grantOf(p).let { it == Grant.GRANTED || it == Grant.ONE_TIME }

    fun setGrant(p: String, g: Grant) {
        grants[p] = g
        if (g == Grant.GRANTED || g == Grant.ONE_TIME) shadowOf(context).grantPermissions(p) else shadowOf(context).denyPermissions(p)
        // Android asks for a rationale after one refusal, and stops asking after the second.
        shadowOf(context.packageManager).setShouldShowRequestPermissionRationale(p, g == Grant.DENIED)
    }

    /** A fresh install: every permission the person gave is gone. */
    fun reset() {
        val all = requested()
        all.forEach { grants[it] = Grant.NOT_ASKED }
        if (all.isNotEmpty()) shadowOf(context).denyPermissions(*all.toTypedArray())
        all.forEach { shadowOf(context.packageManager).setShouldShowRequestPermissionRationale(it, false) }
    }

    private var lastRequest: Any? = null

    /** A permission request the app just made, as the system's dialogs, one group at a time. */
    fun request(activity: Activity): Pending? {
        val req = shadowOf(activity).lastRequestedPermission ?: return null
        if (req === lastRequest) return null
        lastRequest = req
        val asked = req.requestedPermissions.toList()
        witness("permission", "The app asked for ${asked.joinToString(", ") { it.substringAfterLast('.') }}",
            extra = JSONObject().put("permissions", JSONArray(asked)).put("requestCode", req.requestCode))
        val results = LinkedHashMap<String, Int>()
        // What the system answers without asking: an undeclared permission is denied, a normal one granted,
        // one already granted stays granted, one refused for good is refused again with no dialog.
        val toAsk = ArrayList<String>()
        for (p in asked) {
            when {
                p !in manifest -> {
                    results[p] = PackageManager.PERMISSION_DENIED
                    witness("permission", "${p.substringAfterLast('.')} is not in the app's manifest: Android denies it without asking", "error")
                }
                groupOf(p) == null -> results[p] = PackageManager.PERMISSION_GRANTED
                isGranted(p) -> results[p] = PackageManager.PERMISSION_GRANTED
                grantOf(p) == Grant.DENIED_FOREVER -> {
                    results[p] = PackageManager.PERMISSION_DENIED
                    witness("permission", "${p.substringAfterLast('.')} was refused for good: Android answers “denied” without a dialog — only Settings can change it", "warn")
                }
                else -> toAsk += p
            }
        }
        if (Build.VERSION.SDK_INT >= 31 && targetSdk >= 31 && Manifest.permission.ACCESS_FINE_LOCATION in toAsk &&
            Manifest.permission.ACCESS_COARSE_LOCATION !in asked) {
            // Android 12: a target-31 app asking for precise location alone is ignored, with a log line.
            toAsk.remove(Manifest.permission.ACCESS_FINE_LOCATION)
            results[Manifest.permission.ACCESS_FINE_LOCATION] = PackageManager.PERMISSION_DENIED
            witness("permission", "ACCESS_FINE_LOCATION asked without ACCESS_COARSE_LOCATION: Android 12+ ignores the request (no dialog, denied) for an app targeting API $targetSdk", "error")
        }
        val code = req.requestCode
        fun deliver(activity: Activity) {
            val names = asked.toTypedArray()
            val codes = IntArray(names.size) { results[names[it]] ?: PackageManager.PERMISSION_DENIED }
            witness("permission", "The app is told: " + names.indices.joinToString(", ") {
                "${names[it].substringAfterLast('.')} ${if (codes[it] == PackageManager.PERMISSION_GRANTED) "granted" else "denied"}"
            })
            // As the system answers: through the Activity's own dispatch, which also ends the request it
            // holds open (mHasCurrentPermissionsRequest). Calling onRequestPermissionsResult directly left
            // it open, and the app's next request was answered at once with nothing ("Can request only one
            // set of permissions at a time") — no dialog, where a phone shows one.
            val data = Intent().putExtra("android.content.pm.extra.REQUEST_PERMISSIONS_NAMES", names)
                .putExtra("android.content.pm.extra.REQUEST_PERMISSIONS_RESULTS", codes)
            val dispatch = runCatching {
                Activity::class.java.getDeclaredMethod("dispatchRequestPermissionsResult", Int::class.javaPrimitiveType, Intent::class.java)
                    .apply { isAccessible = true }
            }.getOrNull()
            if (dispatch != null) dispatch.invoke(activity, code, data) else activity.onRequestPermissionsResult(code, names, codes)
        }
        val byGroup = toAsk.groupBy { groupOf(it)!! }.entries.toList()
        if (byGroup.isEmpty()) {
            // Nothing to ask: the answer still comes, a moment later, as on a phone.
            deliver(activity)
            return null
        }
        fun dialog(i: Int): Pending {
            val (group, perms) = byGroup[i]
            val json = JSONObject().put("kind", "permission").put("group", group).put("permissions", JSONArray(perms))
                .put("app", appLabel).put("question", "Allow $appLabel to ${questions[group]}?")
                .put("step", i + 1).put("of", byGroup.size)
            val oneTime = group in setOf("location", "camera", "microphone")
            val options = JSONArray()
            if (oneTime) { options.put("While using the app"); options.put("Only this time") } else options.put("Allow")
            options.put("Don't allow")
            json.put("options", options)
            if (group == "location" && Manifest.permission.ACCESS_FINE_LOCATION in perms && Manifest.permission.ACCESS_COARSE_LOCATION in perms) {
                json.put("precision", JSONArray().put("Precise").put("Approximate"))
            }
            return Pending(scope.nextId(), json, stops = false) { m, _ ->
                val choice = m.optString("choice")
                val dismissed = choice == "dismiss"
                val allow = choice == "While using the app" || choice == "Allow" || choice == "Only this time"
                val approximate = m.optString("precision") == "Approximate"
                for (p in perms) {
                    val g = when {
                        dismissed -> grantOf(p)
                        allow && approximate && p == Manifest.permission.ACCESS_FINE_LOCATION -> Grant.DENIED
                        allow -> if (choice == "Only this time") Grant.ONE_TIME else Grant.GRANTED
                        // A second refusal is "don't ask again" (Android 11+).
                        grantOf(p) == Grant.DENIED -> Grant.DENIED_FOREVER
                        else -> Grant.DENIED
                    }
                    if (!dismissed) setGrant(p, g)
                    results[p] = if (isGranted(p)) PackageManager.PERMISSION_GRANTED else PackageManager.PERMISSION_DENIED
                }
                val precision = if (allow && json.has("precision")) (if (approximate) " (approximate)" else " (precise)") else ""
                witness("permission", "“${json.getString("question")}” — ${if (dismissed) "dismissed" else choice}$precision")
                if (i + 1 < byGroup.size) Answer(next = dialog(i + 1)) else Answer(deliver = ::deliver)
            }
        }
        return dialog(0)
    }

    /** Settings: the person changes permissions by hand. */
    fun set(ps: JSONObject) {
        for (p in ps.keys()) {
            val g = when (ps.getString(p)) {
                "granted" -> Grant.GRANTED; "one-time" -> Grant.ONE_TIME; "denied" -> Grant.DENIED
                "denied-forever" -> Grant.DENIED_FOREVER; "not-asked" -> Grant.NOT_ASKED
                else -> throw Contradicted("permission state '${ps.getString(p)}': granted, one-time, denied, denied-forever or not-asked")
            }
            val was = isGranted(p)
            setGrant(p, g)
            witness("permission", "Settings: ${p.substringAfterLast('.')} is now ${ps.getString(p)}" +
                if (was && !isGranted(p)) " (on a phone, taking a permission back stops the app's process)" else "")
        }
    }

    fun state(): JSONArray {
        val perms = JSONArray()
        for (p in requested()) perms.put(JSONObject().put("name", p).put("short", p.substringAfterLast('.')).put("group", groupOf(p))
            .put("state", grantOf(p).name.lowercase().replace('_', '-')))
        return perms
    }
}
