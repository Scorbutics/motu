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

    private val context: Application get() = org.robolectric.RuntimeEnvironment.getApplication()
    private var installed = false

    // ---- the other apps

    /** A stand-in app: a generic name, and the intent filters its kind of app declares. */
    private class StandIn(val id: String, val label: String, val filters: List<IntentFilter>) {
        val component get() = ComponentName("dev.motu.device.$id", "dev.motu.device.$id.Main")
    }

    private fun filter(vararg actions: String, types: List<String> = emptyList(), schemes: List<String> = emptyList(),
                       categories: List<String> = listOf(Intent.CATEGORY_DEFAULT)): IntentFilter = IntentFilter().apply {
        actions.forEach { addAction(it) }
        categories.forEach { addCategory(it) }
        types.forEach { addDataType(it) }
        schemes.forEach { addDataScheme(it) }
    }

    private val standIns: List<StandIn> by lazy {
        val send = arrayOf(Intent.ACTION_SEND, Intent.ACTION_SEND_MULTIPLE)
        listOf(
            StandIn("mail", "Mail", listOf(
                filter(*send, types = listOf("*/*")),
                filter(Intent.ACTION_SENDTO, Intent.ACTION_VIEW, schemes = listOf("mailto")))),
            StandIn("messages", "Messages", listOf(
                filter(*send, types = listOf("text/plain", "image/*", "video/*")),
                filter(Intent.ACTION_SENDTO, Intent.ACTION_VIEW, schemes = listOf("sms", "smsto", "mms", "mmsto")))),
            StandIn("files", "Files", listOf(
                filter(*send, types = listOf("*/*")),
                filter(Intent.ACTION_GET_CONTENT, Intent.ACTION_OPEN_DOCUMENT, types = listOf("*/*"),
                    categories = listOf(Intent.CATEGORY_DEFAULT, Intent.CATEGORY_OPENABLE)),
                filter(Intent.ACTION_GET_CONTENT, Intent.ACTION_OPEN_DOCUMENT, types = listOf("*/*")),
                filter(Intent.ACTION_VIEW, types = listOf("application/*", "text/*")))),
            StandIn("photos", "Photos", listOf(
                filter(*send, types = listOf("image/*", "video/*")),
                filter(Intent.ACTION_VIEW, Intent.ACTION_PICK, Intent.ACTION_GET_CONTENT, types = listOf("image/*", "video/*")),
                filter(MediaStore.ACTION_PICK_IMAGES, types = listOf("image/*", "video/*")),
                filter(MediaStore.ACTION_PICK_IMAGES))),
            StandIn("camera", "Camera", listOf(
                filter(MediaStore.ACTION_IMAGE_CAPTURE, MediaStore.ACTION_VIDEO_CAPTURE, MediaStore.ACTION_IMAGE_CAPTURE_SECURE,
                    MediaStore.INTENT_ACTION_STILL_IMAGE_CAMERA, MediaStore.INTENT_ACTION_VIDEO_CAMERA))),
            StandIn("maps", "Maps", listOf(filter(Intent.ACTION_VIEW, schemes = listOf("geo", "google.navigation")))),
            StandIn("browser", "Browser", listOf(
                filter(Intent.ACTION_VIEW, schemes = listOf("http", "https"),
                    categories = listOf(Intent.CATEGORY_DEFAULT, Intent.CATEGORY_BROWSABLE)),
                filter(Intent.ACTION_WEB_SEARCH))),
            StandIn("phone", "Phone", listOf(filter(Intent.ACTION_DIAL, Intent.ACTION_CALL, Intent.ACTION_VIEW, schemes = listOf("tel")),
                filter(Intent.ACTION_DIAL))),
            StandIn("calendar", "Calendar", listOf(
                filter(Intent.ACTION_INSERT, Intent.ACTION_EDIT, Intent.ACTION_VIEW, types = listOf("vnd.android.cursor.dir/event", "vnd.android.cursor.item/event")))),
            StandIn("settings", "Settings", listOf(
                filter(android.provider.Settings.ACTION_APPLICATION_DETAILS_SETTINGS, schemes = listOf("package")),
                filter(android.provider.Settings.ACTION_SETTINGS, android.provider.Settings.ACTION_LOCATION_SOURCE_SETTINGS,
                    android.provider.Settings.ACTION_WIRELESS_SETTINGS, android.provider.Settings.ACTION_WIFI_SETTINGS,
                    android.provider.Settings.ACTION_APP_NOTIFICATION_SETTINGS, android.provider.Settings.ACTION_BLUETOOTH_SETTINGS,
                    android.provider.Settings.ACTION_SECURITY_SETTINGS, android.provider.Settings.ACTION_DATE_SETTINGS))),
        )
    }
    private val uninstalled = HashSet<String>()

    /** The system's own chooser: ACTION_CHOOSER resolves to it, as on a phone. */
    private val chooser = ComponentName("android", "com.android.internal.app.ChooserActivity")
    /** The system's permission dialog: `requestPermissions` starts it for a result. */
    private val permissionController by lazy {
        // Whichever package the sandbox names as the permission controller: the request Intent is sent to it.
        val pm = context.packageManager
        val pkg = try { pm.javaClass.getMethod("getPermissionControllerPackageName").invoke(pm) as String? } catch (e: Throwable) { null }
        ComponentName(pkg ?: "com.android.permissioncontroller", "com.android.permissioncontroller.permission.ui.GrantPermissionsActivity")
    }

    private fun installApp(app: StandIn) {
        val pm = shadowOf(context.packageManager)
        val pkg = app.component.packageName
        val ai = ApplicationInfo().apply { packageName = pkg; nonLocalizedLabel = app.label; flags = ApplicationInfo.FLAG_INSTALLED }
        pm.installPackage(PackageInfo().apply { packageName = pkg; applicationInfo = ai })
        pm.addActivityIfNotPresent(app.component).apply { nonLocalizedLabel = app.label; applicationInfo = ai; exported = true }
        app.filters.forEach { pm.addIntentFilterForActivity(app.component, it) }
    }

    private fun appOf(component: ComponentName?): StandIn? = standIns.firstOrNull { it.component == component }

    /** The stand-ins that answer [intent], by Android's own matching — what a chooser or "Open with" lists. */
    private fun handlers(intent: Intent): List<StandIn> {
        val found = context.packageManager.queryIntentActivities(Intent(intent).setComponent(null).setPackage(null), PackageManager.MATCH_DEFAULT_ONLY)
        return found.mapNotNull { ri -> appOf(ComponentName(ri.activityInfo.packageName, ri.activityInfo.name)) }.distinct()
    }

    // ---- the device's state (knobs)

    private enum class Grant { NOT_ASKED, GRANTED, ONE_TIME, DENIED, DENIED_FOREVER }
    private val grants = HashMap<String, Grant>()

    private var lat: Double? = null
    private var lng: Double? = null
    private var accuracy = 8.0
    private var locationOn = true
    private val providerOn = linkedMapOf(LocationManager.GPS_PROVIDER to true, LocationManager.NETWORK_PROVIDER to true)

    private val sensorTypes = linkedMapOf(
        "accelerometer" to Sensor.TYPE_ACCELEROMETER, "gyroscope" to Sensor.TYPE_GYROSCOPE,
        "magnetometer" to Sensor.TYPE_MAGNETIC_FIELD, "light" to Sensor.TYPE_LIGHT, "proximity" to Sensor.TYPE_PROXIMITY,
    )
    private val sensors = LinkedHashMap<String, Sensor>()
    private val sensorAbsent = HashSet<String>()
    /** How the phone is held: pitch (top edge up, +) and roll (right edge down, +), in degrees; flat on a table is 0, 0. */
    private var pitch = 0.0
    private var roll = 0.0
    private var lux = 320.0
    private var near = false
    private var spin = doubleArrayOf(0.0, 0.0, 0.0)

    private var network = "wifi"
    private var metered = false
    private var battery = 80
    private var plugged = "none"
    private var saver = false

    private var clipSetByDevice = false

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
    private var ids = 0

    // ---- install: once, before the first Activity, as a phone is set up before an app runs

    fun install() {
        if (installed) return
        installed = true
        shadowOf(context).checkActivities(true)
        val pm = shadowOf(context.packageManager)
        pm.addActivityIfNotPresent(chooser).apply { exported = true }
        pm.addIntentFilterForActivity(chooser, filter(Intent.ACTION_CHOOSER))
        pm.addActivityIfNotPresent(permissionController).apply { exported = true }
        pm.addIntentFilterForActivity(permissionController, filter(REQUEST_PERMISSIONS))
        standIns.forEach(::installApp)
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        for ((name, type) in sensorTypes) {
            val s = ShadowSensor.newInstance(type)
            if (type == Sensor.TYPE_PROXIMITY) shadowOf(s).setMaximumRange(5f)
            sensors[name] = s
            shadowOf(sm).addSensor(s)
        }
        applyLocation(deliver = false)
        applyNetwork(notify = false)
        applyBattery(previous = null)
        (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).addPrimaryClipChangedListener {
            if (clipSetByDevice) return@addPrimaryClipChangedListener
            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            val clip = cm.primaryClip
            val text = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString() ?: ""
            val sensitive = clip?.description?.extras?.getBoolean("android.content.extra.IS_SENSITIVE") == true
            witness("clipboard", if (sensitive) "Copied to the clipboard (marked sensitive: shown as •••)" else "Copied to the clipboard: “${text.take(200)}”",
                extra = JSONObject().put("text", if (sensitive) JSONObject.NULL else text).put("sensitive", sensitive))
        }
        resetVibrator()
        ShadowAudioTrack.addAudioDataListener(audioListener)
        Decoders.install() // MediaCodec's audio decoders, for ExoPlayer and any app that decodes itself
    }

    /** A fresh install: the permissions the person gave are gone; the phone itself stays as it is. */
    fun freshInstall() {
        val all = requested()
        all.forEach { grants[it] = Grant.NOT_ASKED }
        if (all.isNotEmpty()) shadowOf(context).denyPermissions(*all.toTypedArray())
        all.forEach { shadowOf(context.packageManager).setShouldShowRequestPermissionRationale(it, false) }
        // An uninstall takes the app's notifications with it.
        (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancelAll()
        notified.clear()
        shade.clear()
        seenListeners.clear()
        seenLocationListeners.clear()
    }

    private fun witness(service: String, text: String, level: String = "info", extra: JSONObject? = null) {
        val e = extra ?: JSONObject()
        note(e.put("kind", "device").put("service", service).put("text", text).put("level", level))
    }

    // ---- permissions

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
    private fun groupOf(p: String) = groups.entries.firstOrNull { p in it.value }?.key

    private val manifestPermissions: List<String> by lazy {
        @Suppress("DEPRECATION")
        context.packageManager.getPackageInfo(context.packageName, PackageManager.GET_PERMISSIONS).requestedPermissions?.toList() ?: emptyList()
    }
    /** The runtime ("dangerous") permissions the app's manifest asks for: the ones a person grants. */
    private fun requested() = manifestPermissions.filter { groupOf(it) != null }
    private val targetSdk get() = context.applicationInfo.targetSdkVersion
    private val appLabel get() = context.applicationInfo.loadLabel(context.packageManager).toString()

    private fun grantOf(p: String) = grants[p] ?: Grant.NOT_ASKED
    private fun isGranted(p: String) = grantOf(p).let { it == Grant.GRANTED || it == Grant.ONE_TIME }

    private fun setGrant(p: String, g: Grant) {
        grants[p] = g
        if (g == Grant.GRANTED || g == Grant.ONE_TIME) shadowOf(context).grantPermissions(p) else shadowOf(context).denyPermissions(p)
        // Android asks for a rationale after one refusal, and stops asking after the second.
        shadowOf(context.packageManager).setShouldShowRequestPermissionRationale(p, g == Grant.DENIED)
    }

    private var lastRequest: Any? = null

    /** A permission request the app just made, as the system's dialogs, one group at a time. */
    private fun permissionRequest(activity: Activity): Pending? {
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
                p !in manifestPermissions -> {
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
            return Pending(++ids, json, stops = false) { m, _ ->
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

    // ---- what the app hands to the system

    /**
     * An Intent no Activity of the app answers. Returns the request the system shows for it, or null when
     * it is only reported (nothing installed shows anything for it).
     */
    fun leaving(intent: Intent, requestCode: Int?): Pending? {
        val action = intent.action
        if (action == Intent.ACTION_CHOOSER) return share(intent, requestCode)
        if (action == MediaStore.ACTION_IMAGE_CAPTURE || action == MediaStore.ACTION_VIDEO_CAPTURE || action == MediaStore.ACTION_IMAGE_CAPTURE_SECURE) {
            return capture(intent, requestCode)
        }
        val apps = handlers(intent)
        if (apps.isEmpty()) {
            witness("intent", "Nothing on this phone answers ${describe(intent)}: on a phone the app gets ActivityNotFoundException", "error")
            return null
        }
        if (action in pickActions) {
            return pick(intent, requestCode)
        }
        if (action == Intent.ACTION_SEND || action == Intent.ACTION_SEND_MULTIPLE) {
            // A send with no chooser: Android shows its resolver ("Share with"), with Just once / Always.
            return share(intent, requestCode, chooserIntent = null)
        }
        if (apps.size == 1) return openNow(apps.single(), intent, requestCode)
        return resolver(intent, requestCode, apps)
    }

    private fun describe(intent: Intent): String = buildString {
        append(intent.action?.removePrefix("android.intent.action.") ?: "an Intent")
        intent.data?.let { append(" ").append(it) }
        intent.type?.let { append(" (").append(it).append(")") }
    }

    private fun returnResult(requestCode: Int?, intent: Intent, code: Int, data: Intent?): ((Activity) -> Unit)? =
        // A plain startActivity is a request code of -1: no result goes back.
        if (requestCode == null || requestCode < 0) null else { a ->
            witness("result", "The app gets its result: ${if (code == Activity.RESULT_OK) "RESULT_OK" else "RESULT_CANCELED"}${if (data?.data != null) " with ${data.data}" else ""}")
            shadowOf(a).receiveResult(intent, code, data)
        }

    private fun opened(app: StandIn, intent: Intent, requestCode: Int?, started: Intent = intent): Answer {
        val shown = JSONObject().put("app", app.label).put("id", app.id).put("intent", intentJson(intent))
        witness("intent", "${app.label} opened with ${describe(intent)}", extra = JSONObject().put("app", app.label))
        // The other app sets no result of its own: what a caller waiting on one gets when it comes back.
        return Answer(opens = shown, deliver = returnResult(requestCode, started, Activity.RESULT_CANCELED, null))
    }

    private fun openNow(app: StandIn, intent: Intent, requestCode: Int?): Pending =
        // An Intent with one app to take it opens that app directly: a request with nothing to ask.
        Pending(++ids, JSONObject().put("kind", "open").put("app", app.label), stops = true) { _, _ -> opened(app, intent, requestCode) }

    private fun resolver(intent: Intent, requestCode: Int?, apps: List<StandIn>): Pending {
        val json = JSONObject().put("kind", "resolver").put("title", "Open with").put("intent", intentJson(intent))
            .put("targets", JSONArray().also { a -> apps.forEach { a.put(JSONObject().put("id", it.id).put("label", it.label)) } })
        return Pending(++ids, json, stops = false) { m, _ ->
            val app = apps.firstOrNull { it.id == m.optString("choice") }
            if (app == null) {
                witness("intent", "“Open with” cancelled")
                Answer(deliver = returnResult(requestCode, intent, Activity.RESULT_CANCELED, null))
            } else opened(app, intent, requestCode)
        }
    }

    /** The intent as the page shows it: action, data, type, flags that matter, and every extra a person could read. */
    private fun intentJson(intent: Intent): JSONObject {
        val o = JSONObject().put("action", intent.action ?: JSONObject.NULL).put("data", intent.dataString ?: JSONObject.NULL)
            .put("type", intent.type ?: JSONObject.NULL)
        val extras = JSONObject()
        intent.extras?.let { b ->
            for (k in b.keySet()) {
                @Suppress("DEPRECATION") val v = b.get(k)
                val j: Any? = when (v) {
                    is String, is Number, is Boolean -> v
                    is CharSequence -> v.toString()
                    is Array<*> -> JSONArray(v.map { it?.toString() })
                    is Uri -> v.toString()
                    is ArrayList<*> -> JSONArray(v.map { it?.toString() })
                    null -> null
                    else -> v.javaClass.simpleName
                }
                if (j != null) extras.put(k.removePrefix("android.intent.extra."), j)
            }
        }
        o.put("extras", extras)
        val flags = JSONArray()
        if (intent.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0) flags.put("GRANT_READ_URI_PERMISSION")
        if (intent.flags and Intent.FLAG_GRANT_WRITE_URI_PERMISSION != 0) flags.put("GRANT_WRITE_URI_PERMISSION")
        if (intent.flags and Intent.FLAG_ACTIVITY_NEW_TASK != 0) flags.put("NEW_TASK")
        o.put("flags", flags)
        return o
    }

    // ---- share

    private fun share(intent: Intent, requestCode: Int?, chooserIntent: Intent? = intent): Pending? {
        @Suppress("DEPRECATION")
        val inner = if (chooserIntent != null) chooserIntent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT) ?: return null else intent
        val json = JSONObject().put("kind", "share").put("chooser", chooserIntent != null)
        val title = chooserIntent?.getCharSequenceExtra(Intent.EXTRA_TITLE)?.toString()
        json.put("title", title ?: if (chooserIntent == null) "Share with" else JSONObject.NULL)
        json.put("action", inner.action).put("type", inner.type ?: JSONObject.NULL)
        json.put("text", inner.getCharSequenceExtra(Intent.EXTRA_TEXT)?.toString() ?: JSONObject.NULL)
        json.put("html", inner.getStringExtra(Intent.EXTRA_HTML_TEXT) ?: JSONObject.NULL)
        json.put("subject", inner.getStringExtra(Intent.EXTRA_SUBJECT) ?: JSONObject.NULL)
        json.put("previewTitle", inner.getCharSequenceExtra(Intent.EXTRA_TITLE)?.toString() ?: JSONObject.NULL)
        for ((k, name) in listOf(Intent.EXTRA_EMAIL to "to", Intent.EXTRA_CC to "cc", Intent.EXTRA_BCC to "bcc")) {
            inner.getStringArrayExtra(k)?.let { json.put(name, JSONArray(it.toList())) }
        }
        val issues = JSONArray()
        // The streams: what a target receives, whether it can read them, and what they look like.
        @Suppress("DEPRECATION")
        val streams: List<Uri> = when (inner.action) {
            Intent.ACTION_SEND_MULTIPLE -> inner.getParcelableArrayListExtra<Uri>(Intent.EXTRA_STREAM) ?: emptyList()
            else -> listOfNotNull(inner.getParcelableExtra<Uri>(Intent.EXTRA_STREAM))
        }
        val clip = inner.clipData
        val clipUris = (0 until (clip?.itemCount ?: 0)).mapNotNull { clip!!.getItemAt(it).uri }
        val streamJson = JSONArray()
        for (u in streams) {
            val s = JSONObject().put("uri", u.toString())
            val type = try { context.contentResolver.getType(u) } catch (e: Exception) { null }
            s.put("type", type ?: inner.type ?: JSONObject.NULL)
            val readable = when (u.scheme) {
                "file" -> {
                    if (targetSdk >= 24) issues.put("A file:// URI ($u): on a phone startActivity throws FileUriExposedException (app targets API $targetSdk)")
                    false
                }
                "content" -> {
                    val own = u.authority?.let { a -> context.packageManager.resolveContentProvider(a, 0)?.packageName == context.packageName } ?: false
                    // Android copies EXTRA_STREAM into ClipData and adds the read grant when the app starts a send.
                    val granted = (inner.flags and Intent.FLAG_GRANT_READ_URI_PERMISSION != 0) || inner.action == Intent.ACTION_SEND || u in clipUris
                    if (own && !granted) issues.put("$u is the app's, with no read grant: the target cannot open it")
                    !own || granted
                }
                else -> true
            }
            s.put("readable", readable)
            try {
                context.contentResolver.openInputStream(u)?.use { input ->
                    val bytes = input.readBytes()
                    s.put("size", bytes.size)
                    if ((type ?: inner.type ?: "").startsWith("image/")) thumbnail(bytes)?.let { s.put("thumbnail", it) }
                }
            } catch (e: Exception) {
                s.put("error", "${e.javaClass.simpleName}: ${e.message}")
                issues.put("$u cannot be opened: ${e.javaClass.simpleName}")
            }
            s.put("name", u.lastPathSegment ?: u.toString())
            streamJson.put(s)
        }
        json.put("streams", streamJson)
        if (inner.action == Intent.ACTION_SEND_MULTIPLE && streams.isEmpty()) issues.put("SEND_MULTIPLE with no EXTRA_STREAM list: targets receive nothing to attach")
        // A Binder transaction carries the whole Intent: past 1 MB it fails (TransactionTooLargeException).
        fun parcelSize(i: Intent) = Parcel.obtain().let { p -> try { i.writeToParcel(p, 0); p.dataSize() } catch (e: Throwable) { -1 } finally { p.recycle() } }
        val size = parcelSize(chooserIntent ?: intent).takeIf { it >= 0 } ?: parcelSize(inner)
        if (size >= 0) json.put("bytes", size)
        chooserIntent?.extras?.let { json.put("chooserExtras", JSONArray(it.keySet().map { k -> k.removePrefix("android.intent.extra.") })) }
        if (size > 1_000_000) issues.put("The Intent is ${size / 1024} KB: past Binder's 1 MB, startActivity fails with TransactionTooLargeException")
        else if (size > 500_000) issues.put("The Intent is ${size / 1024} KB: close to Binder's 1 MB limit")
        val excluded: List<ComponentName> = chooserIntent?.let {
            @Suppress("DEPRECATION")
            (it.getParcelableArrayExtra(Intent.EXTRA_EXCLUDE_COMPONENTS)?.mapNotNull { c -> c as? ComponentName }) ?: emptyList()
        } ?: emptyList()
        val apps = handlers(inner).filter { it.component !in excluded }
        val targets = JSONArray()
        apps.forEach { targets.put(JSONObject().put("id", it.id).put("label", it.label)) }
        json.put("targets", targets)
        if (excluded.isNotEmpty()) json.put("excluded", JSONArray(excluded.map { appOf(it)?.label ?: it.flattenToShortString() }))
        // What the chooser offers on top of the apps: the app's own extra targets and actions.
        @Suppress("DEPRECATION")
        val initial = chooserIntent?.getParcelableArrayExtra(Intent.EXTRA_INITIAL_INTENTS)?.mapNotNull { it as? Intent } ?: emptyList()
        if (initial.isNotEmpty()) json.put("initial", JSONArray(initial.map { describe(it) }))
        @Suppress("DEPRECATION")
        val custom = if (Build.VERSION.SDK_INT >= 34) chooserIntent?.getParcelableArrayExtra(Intent.EXTRA_CHOOSER_CUSTOM_ACTIONS)
            ?.mapNotNull { (it as? android.service.chooser.ChooserAction)?.label?.toString() } ?: emptyList() else emptyList()
        if (custom.isNotEmpty()) json.put("actions", JSONArray(custom))
        // The callback a chooser can carry: which component the person picked.
        // Android 15 keeps it under CHOOSER_RESULT_INTENT_SENDER; before, EXTRA_CHOSEN_COMPONENT_INTENT_SENDER.
        @Suppress("DEPRECATION")
        val sender = chooserIntent?.let {
            it.getParcelableExtra<android.content.IntentSender>("android.intent.extra.CHOOSER_RESULT_INTENT_SENDER")
                ?: it.getParcelableExtra<android.content.IntentSender>(Intent.EXTRA_CHOSEN_COMPONENT_INTENT_SENDER)
        }
        /** What the chooser tells the app: the component picked, and on Android 15 a ChooserResult (or that Copy was used). */
        fun tellChooser(component: ComponentName?, copy: Boolean) {
            if (sender == null) return
            val fill = Intent()
            if (component != null) fill.putExtra(Intent.EXTRA_CHOSEN_COMPONENT, component)
            if (Build.VERSION.SDK_INT >= 35) try {
                val cls = Class.forName("android.service.chooser.ChooserResult")
                val type = cls.getField(if (copy) "CHOOSER_RESULT_COPY" else "CHOOSER_RESULT_SELECTED_COMPONENT").getInt(null)
                val result = cls.getConstructor(Int::class.javaPrimitiveType, ComponentName::class.java, Boolean::class.javaPrimitiveType)
                    .newInstance(type, component, false) as android.os.Parcelable
                fill.putExtra("android.intent.extra.CHOOSER_RESULT", result)
            } catch (e: Throwable) { }
            try {
                sender.sendIntent(context, Activity.RESULT_OK, fill, null, null)
                shadowOf(Looper.getMainLooper()).idle()
                witness("share", "The chooser told the app: " + (if (copy) "Copy" else "EXTRA_CHOSEN_COMPONENT = ${component?.flattenToShortString()}"))
            } catch (e: Exception) {
                witness("share", "The chooser's callback failed: ${e.javaClass.simpleName}: ${e.message}", "error")
            }
        }
        json.put("callback", sender != null)
        val text = json.opt("text") as? String
        if (text != null) json.put("copy", true)
        json.put("issues", issues)
        json.put("intent", intentJson(inner))
        witness("share", "The app opened the share sheet${title?.let { ": “$it”" } ?: ""} — ${inner.type ?: "no type"}, ${streams.size} attachment(s), ${apps.size} app(s) can take it",
            extra = JSONObject().put("title", title ?: JSONObject.NULL))
        for (i in 0 until issues.length()) witness("share", issues.getString(i), "error")
        if (inner.type == null) witness("share", "The shared Intent has no MIME type: only apps accepting */* are listed", "warn")
        return Pending(++ids, json, stops = false) { m, _ ->
            val choice = m.optString("choice")
            val app = apps.firstOrNull { it.id == choice }
            when {
                choice == "copy" && text != null -> {
                    clipSetByDevice = true
                    try {
                        (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).setPrimaryClip(ClipData.newPlainText(null, text))
                    } finally { clipSetByDevice = false }
                    witness("share", "Copied from the share sheet: “${text.take(120)}”")
                    tellChooser(null, copy = true)
                    Answer(deliver = returnResult(requestCode, intent, Activity.RESULT_CANCELED, null))
                }
                app != null && inner.action in pickActions -> {
                    // A chooser over a pick (`createChooser(GET_CONTENT)`): the app chosen is the picker,
                    // and what it picks is the result of the chooser the app started.
                    tellChooser(app.component, copy = false)
                    Answer(next = pick(inner, requestCode, started = intent))
                }
                app != null -> {
                    tellChooser(app.component, copy = false)
                    opened(app, inner, requestCode, started = intent)
                }
                else -> {
                    witness("share", "Share sheet dismissed: nothing was sent")
                    Answer(deliver = returnResult(requestCode, intent, Activity.RESULT_CANCELED, null))
                }
            }
        }
    }

    private fun thumbnail(bytes: ByteArray, max: Int = 160): String? = try {
        val b = BitmapFactory.decodeByteArray(bytes, 0, bytes.size) ?: null
        b?.let {
            val scale = max.toFloat() / maxOf(it.width, it.height)
            val t = if (scale < 1) Bitmap.createScaledBitmap(it, (it.width * scale).toInt().coerceAtLeast(1), (it.height * scale).toInt().coerceAtLeast(1), true) else it
            val out = ByteArrayOutputStream()
            t.compress(Bitmap.CompressFormat.JPEG, 80, out)
            "data:image/jpeg;base64," + Base64.encodeToString(out.toByteArray(), Base64.NO_WRAP)
        }
    } catch (e: Throwable) { null }

    // ---- camera

    private fun capture(intent: Intent, requestCode: Int?): Pending? {
        val camera = handlers(intent).firstOrNull() ?: run {
            witness("camera", "No camera app on this phone answers ${describe(intent)}: the app gets ActivityNotFoundException", "error")
            return null
        }
        @Suppress("DEPRECATION")
        val output = intent.getParcelableExtra<Uri>(MediaStore.EXTRA_OUTPUT)
        val video = intent.action == MediaStore.ACTION_VIDEO_CAPTURE
        if (Manifest.permission.CAMERA in manifestPermissions && !isGranted(Manifest.permission.CAMERA)) {
            // Documented for IMAGE_CAPTURE: an app that DECLARES CAMERA must hold it to use the camera app.
            witness("camera", "The app declares CAMERA and does not hold it: on a phone this startActivity throws SecurityException", "error")
        }
        val json = JSONObject().put("kind", "camera").put("app", camera.label).put("video", video)
            .put("output", output?.toString() ?: JSONObject.NULL)
        witness("camera", "The app opened the camera${if (output != null) ", to write to $output" else " (no EXTRA_OUTPUT: a small thumbnail comes back in “data”)"}")
        return Pending(++ids, json, stops = true) { m, _ ->
            val photo = m.optString("image").takeIf { it.isNotEmpty() }?.substringAfter("base64,")?.let { Base64.decode(it, Base64.DEFAULT) }
            if (m.optString("choice") != "capture" || photo == null || video) {
                witness("camera", if (video) "Video capture is not recorded here: the camera answers RESULT_CANCELED" else "The camera was closed without a photo")
                return@Pending Answer(deliver = returnResult(requestCode, intent, Activity.RESULT_CANCELED, null))
            }
            var data: Intent? = null
            if (output != null) {
                try {
                    context.contentResolver.openOutputStream(output)?.use { it.write(photo) }
                        ?: throw IllegalStateException("no stream")
                    witness("camera", "The camera wrote ${photo.size / 1024} KB to $output")
                } catch (e: Exception) {
                    witness("camera", "The camera could not write to $output: ${e.javaClass.simpleName}: ${e.message}", "error")
                }
            } else {
                val bmp = BitmapFactory.decodeByteArray(photo, 0, photo.size)
                val small = bmp?.let { Bitmap.createScaledBitmap(it, 160, (160f * it.height / it.width).toInt().coerceAtLeast(1), true) }
                data = Intent().putExtra("data", small)
            }
            Answer(deliver = returnResult(requestCode, intent, Activity.RESULT_OK, data))
        }
    }

    // ---- picking a file or a photo

    private var picked = 0

    private val pickActions = setOf(Intent.ACTION_GET_CONTENT, Intent.ACTION_OPEN_DOCUMENT, Intent.ACTION_PICK, MediaStore.ACTION_PICK_IMAGES)

    private fun pick(intent: Intent, requestCode: Int?, started: Intent = intent): Pending {
        val multiple = intent.getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE, false) ||
            (intent.action == MediaStore.ACTION_PICK_IMAGES && intent.getIntExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, 1) > 1)
        val types = intent.getStringArrayExtra(Intent.EXTRA_MIME_TYPES)?.toList() ?: listOfNotNull(intent.type)
        val app = handlers(intent).first()
        val json = JSONObject().put("kind", "pick").put("app", app.label).put("multiple", multiple)
            .put("types", JSONArray(types.ifEmpty { listOf("*/*") })).put("action", intent.action)
        witness("pick", "The app asked to pick ${if (multiple) "files" else "a file"} (${types.ifEmpty { listOf("*/*") }.joinToString()}) — ${app.label} opened")
        return Pending(++ids, json, stops = true) { m, _ ->
            val files = m.optJSONArray("files")
            if (m.optString("choice") != "pick" || files == null || files.length() == 0) {
                witness("pick", "Nothing picked")
                return@Pending Answer(deliver = returnResult(requestCode, started, Activity.RESULT_CANCELED, null))
            }
            val uris = (0 until files.length()).map { i ->
                val f = files.getJSONObject(i)
                val bytes = Base64.decode(f.getString("data").substringAfter("base64,"), Base64.DEFAULT)
                val uri = Uri.parse("content://dev.motu.device.media/picked/${++picked}/${Uri.encode(f.optString("name", "file"))}")
                shadowOf(context.contentResolver).registerInputStreamSupplier(uri) { bytes.inputStream() }
                uri
            }
            val data = Intent().setData(uris.first()).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            if (uris.size > 1) data.clipData = ClipData.newRawUri(null, uris.first()).also { c -> uris.drop(1).forEach { c.addItem(ClipData.Item(it)) } }
            witness("pick", "Picked ${uris.size} file(s): ${uris.joinToString { it.lastPathSegment ?: "" }}")
            Answer(deliver = returnResult(requestCode, started, Activity.RESULT_OK, data))
        }
    }

    // ---- observing the app: after each step the app takes

    /** What the app did since the last look. Returns a request the system now shows (a permission dialog), if any. */
    fun observe(activity: Activity?): Pending? {
        if (!installed) return null
        val asked = activity?.let { permissionRequest(it) }
        observeSensors()
        observeLocation()
        observeVibration()
        observeNotifications()
        observeAudio()
        return asked
    }

    // ---- audio: what the app plays, through any AudioTrack — its own, or OpenSL ES's and AAudio's (Ndk)

    /** One track's sound since the witness last spoke of it. */
    private class Heard(val api: String, val format: AudioFormat) {
        var bytes = 0L
        var peak = 0.0
        var lastNs = 0L
        var playing = false   // announced as playing, and not yet as stopped
    }
    private val heard = java.util.WeakHashMap<AudioTrack, Heard>()

    /** Called on whichever thread writes the track (a native stream's own): only counts. */
    private val audioListener = ShadowAudioTrack.OnAudioDataWrittenListener { track, data, format ->
        synchronized(heard) {
            val h = heard.getOrPut(track) { Heard(Ndk.audioApiOf(track) ?: Media.apiOf(track) ?: "AudioTrack", format) }
            h.bytes += data.size
            h.peak = maxOf(h.peak, peakOf(data, format.encoding))
            h.lastNs = System.nanoTime()
        }
        LiveAudio.heard(track, data, format)
    }

    /** The loudest sample in [data], 0..1 of full scale. */
    private fun peakOf(data: ByteArray, encoding: Int): Double {
        val b = ByteBuffer.wrap(data).order(java.nio.ByteOrder.LITTLE_ENDIAN)
        var peak = 0.0
        when (encoding) {
            AudioFormat.ENCODING_PCM_8BIT -> for (x in data) peak = maxOf(peak, Math.abs((x.toInt() and 0xff) - 128) / 128.0)
            AudioFormat.ENCODING_PCM_16BIT -> while (b.remaining() >= 2) peak = maxOf(peak, Math.abs(b.short.toInt()) / 32768.0)
            AudioFormat.ENCODING_PCM_FLOAT -> while (b.remaining() >= 4) peak = maxOf(peak, Math.abs(b.float.toDouble()))
            AudioFormat.ENCODING_PCM_32BIT -> while (b.remaining() >= 4) peak = maxOf(peak, Math.abs(b.int.toDouble()) / 2147483648.0)
            AudioFormat.ENCODING_PCM_24BIT_PACKED -> while (b.remaining() >= 3) {
                val v = (b.get().toInt() and 0xff) or ((b.get().toInt() and 0xff) shl 8) or (b.get().toInt() shl 16)
                peak = maxOf(peak, Math.abs(v) / 8388608.0)
            }
        }
        return minOf(peak, 1.0)
    }

    private fun describe(f: AudioFormat): String {
        val channels = when (f.channelCount) { 1 -> "mono"; 2 -> "stereo"; else -> "${f.channelCount} channels" }
        val sample = when (f.encoding) {
            AudioFormat.ENCODING_PCM_8BIT -> "8-bit"; AudioFormat.ENCODING_PCM_16BIT -> "16-bit"; AudioFormat.ENCODING_PCM_FLOAT -> "float"
            AudioFormat.ENCODING_PCM_24BIT_PACKED -> "24-bit"; AudioFormat.ENCODING_PCM_32BIT -> "32-bit"; else -> "encoding ${f.encoding}"
        }
        return "${f.sampleRate} Hz, $channels, $sample"
    }

    private fun dbfs(peak: Double) = if (peak <= 0.0) "silence" else "peak %.0f dBFS".format(20 * Math.log10(peak))

    /** A track that has written nothing for this long has stopped playing. */
    private val quietNs = 500_000_000L

    private fun observeAudio() {
        while (true) {
            val (api, what) = Ndk.audioRefusals.poll() ?: break
            witness("audio", "$api: $what", "warn", JSONObject().put("api", api))
        }
        val now = System.nanoTime()
        val said = mutableListOf<Triple<String, String, JSONObject>>()
        synchronized(heard) {
            for (h in heard.values) {
                val frameBytes = maxOf(1, h.format.frameSizeInBytes)
                val seconds = h.bytes.toDouble() / frameBytes / maxOf(1, h.format.sampleRate)
                val extra = JSONObject().put("api", h.api).put("rate", h.format.sampleRate).put("channels", h.format.channelCount)
                    .put("encoding", h.format.encoding)
                if (!h.playing && h.bytes > 0 && now - h.lastNs < quietNs) {
                    h.playing = true
                    said += Triple("The app plays audio through ${h.api}: ${describe(h.format)}", "info", extra)
                } else if (h.playing && now - h.lastNs >= quietNs) {
                    h.playing = false
                    said += Triple("The app stopped playing (${h.api}): %.1f s, ${dbfs(h.peak)}".format(seconds), "info",
                        extra.put("seconds", seconds).put("peak", h.peak))
                    h.bytes = 0; h.peak = 0.0
                }
            }
        }
        for ((text, level, extra) in said) witness("audio", text, level, extra)
    }

    private val seenListeners = HashSet<Int>()

    private fun observeSensors() {
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val shadow = shadowOf(sm)
        val now = shadow.listeners.map { System.identityHashCode(it) }.toSet()
        for ((name, s) in sensors) {
            for (l in shadow.listeners) {
                val key = System.identityHashCode(l) * 31 + s.type
                if (shadow.hasListener(l, s) && seenListeners.add(key)) {
                    witness("sensor", "The app listens to the $name", extra = JSONObject().put("sensor", name))
                    // A sensor delivers its current value promptly after a listener registers.
                    sendSensor(name, burst = 8)
                }
            }
        }
        seenListeners.retainAll { k -> now.any { h -> sensors.values.any { s -> h * 31 + s.type == k } } }
    }

    private fun sensorValues(name: String): FloatArray {
        val g = 9.80665
        val p = Math.toRadians(pitch); val r = Math.toRadians(roll)
        return when (name) {
            "accelerometer" -> floatArrayOf((g * Math.cos(p) * Math.sin(r)).toFloat(), (g * Math.sin(p)).toFloat(), (g * Math.cos(p) * Math.cos(r)).toFloat())
            "gyroscope" -> floatArrayOf(spin[0].toFloat(), spin[1].toFloat(), spin[2].toFloat())
            "magnetometer" -> floatArrayOf(0f, (22 * Math.cos(p)).toFloat(), (-40 * Math.cos(p)).toFloat())
            "light" -> floatArrayOf(lux.toFloat())
            "proximity" -> floatArrayOf(if (near) 0f else 5f)
            else -> floatArrayOf()
        }
    }

    private var sensorTime = 0L

    /** The sensor's current reading to every listener of it, [burst] times (filters in apps settle on a run of readings). */
    private fun sendSensor(name: String, burst: Int = 10) {
        val s = sensors[name] ?: return
        if (name in sensorAbsent) return
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        repeat(burst) {
            sensorTime = maxOf(sensorTime + 20_000_000L, SystemClock.elapsedRealtimeNanos())
            val e = SensorEventBuilder.newBuilder().setSensor(s).setValues(sensorValues(name)).setTimestamp(sensorTime)
                .setAccuracy(SensorManager.SENSOR_STATUS_ACCURACY_HIGH).build()
            shadowOf(sm).sendSensorEventToListeners(e, s)
        }
        shadowOf(Looper.getMainLooper()).idle()
    }

    private val seenLocationListeners = HashSet<Int>()

    private fun observeLocation() {
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val shadow = shadowOf(lm)
        var fresh = false
        val now = HashSet<Int>()
        for (provider in providerOn.keys + LocationManager.FUSED_PROVIDER + LocationManager.PASSIVE_PROVIDER) {
            for (l in shadow.getLocationUpdateListeners(provider)) {
                val key = System.identityHashCode(l) * 31 + provider.hashCode()
                now += key
                if (seenLocationListeners.add(key)) {
                    val interval = shadow.getLocationRequests(provider).firstOrNull()?.intervalMillis
                    witness("location", "The app listens to $provider locations${interval?.let { " every ${it} ms" } ?: ""}" +
                        if (lat == null) " — no position set on this phone yet" else "", extra = JSONObject().put("provider", provider))
                    fresh = true
                }
            }
        }
        seenLocationListeners.retainAll(now)
        if (fresh) deliverLocation()
    }

    private fun locationGranted() = isGranted(Manifest.permission.ACCESS_FINE_LOCATION) || isGranted(Manifest.permission.ACCESS_COARSE_LOCATION)

    private fun deliverLocation() {
        val la = lat ?: return
        val ln = lng ?: return
        if (!locationOn) return
        val lm0 = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        if (providerOn.keys.none { shadowOf(lm0).getLocationUpdateListeners(it).isNotEmpty() }) return
        if (!locationGranted()) {
            witness("location", "No location permission: the app gets no position (on a phone, requesting updates throws SecurityException)", "warn")
            return
        }
        val precise = isGranted(Manifest.permission.ACCESS_FINE_LOCATION)
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        for ((provider, on) in providerOn) {
            if (!on) continue
            val l = Location(provider).apply {
                // Approximate location: Android hands out a position good to about 2 km.
                latitude = if (precise) la else Math.round(la * 50) / 50.0
                longitude = if (precise) ln else Math.round(ln * 50) / 50.0
                accuracy = if (precise) this@Device.accuracy.toFloat() else 2000f
                time = System.currentTimeMillis()
                elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
            }
            shadowOf(lm).simulateLocation(l)
        }
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun resetVibrator() {
        try {
            val c = ShadowVibrator::class.java
            c.getDeclaredField("milliseconds").apply { isAccessible = true }.setLong(null, -1L)
            c.getDeclaredField("pattern").apply { isAccessible = true }.set(null, null)
            (c.getDeclaredField("vibrationEffectSegments").apply { isAccessible = true }.get(null) as MutableList<*>).clear()
            (c.getDeclaredField("primitiveEffects").apply { isAccessible = true }.get(null) as MutableList<*>).clear()
        } catch (e: Throwable) { }
    }

    private fun observeVibration() {
        val c = ShadowVibrator::class.java
        val ms = try { c.getDeclaredField("milliseconds").apply { isAccessible = true }.getLong(null) } catch (e: Throwable) { -1L }
        val pattern = try { c.getDeclaredField("pattern").apply { isAccessible = true }.get(null) as LongArray? } catch (e: Throwable) { null }
        val segments = try { (c.getDeclaredField("vibrationEffectSegments").apply { isAccessible = true }.get(null) as List<*>).toList() } catch (e: Throwable) { emptyList<Any>() }
        if (ms < 0 && pattern == null && segments.isEmpty()) return
        // On/off steps: a pattern's, or each segment's duration and whether it vibrates.
        val steps = ArrayList<Pair<Long, Boolean>>()
        if (segments.isNotEmpty()) {
            for (s in segments) {
                val d = try { s!!.javaClass.getMethod("getDuration").invoke(s) as Long } catch (e: Throwable) { continue }
                val amp = try { (s!!.javaClass.getMethod("getAmplitude").invoke(s) as Float) } catch (e: Throwable) { 1f }
                steps += d to (amp != 0f)
            }
        } else if (pattern != null) {
            pattern.forEachIndexed { i, d -> steps += d to (i % 2 == 1) }
        } else steps += ms to true
        val merged = steps.filter { it.first > 0 }
        val total = merged.filter { it.second }.sumOf { it.first }
        val words = if (merged.size == 1) "${total} ms" else merged.joinToString(", ") { "${it.first} ${if (it.second) "on" else "off"}" }
        witness("vibration", "Vibrated: $words", extra = JSONObject().put("steps", JSONArray(merged.map { JSONArray().put(it.first).put(it.second) })))
        resetVibrator()
    }

    private val notified = HashMap<String, Any>()
    private val shade = LinkedHashMap<String, JSONObject>()

    private fun observeNotifications() {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val active = shadowOf(nm).activeNotifications
        val keys = HashSet<String>()
        for (sbn in active) {
            val key = "${sbn.tag ?: ""}#${sbn.id}"
            keys += key
            val n = sbn.notification
            if (notified[key] === n) continue
            notified[key] = n
            val title = n.extras.getCharSequence(android.app.Notification.EXTRA_TITLE)?.toString()
            val text = n.extras.getCharSequence(android.app.Notification.EXTRA_TEXT)?.toString()
            val channel = if (Build.VERSION.SDK_INT >= 26) n.channelId?.let { nm.getNotificationChannel(it) } else null
            val dropped = when {
                Build.VERSION.SDK_INT >= 26 && targetSdk >= 26 && channel == null ->
                    "No channel “${n.channelId}”: Android drops this notification (logs “No Channel found”)"
                Build.VERSION.SDK_INT >= 33 && targetSdk >= 33 && Manifest.permission.POST_NOTIFICATIONS in manifestPermissions &&
                    !isGranted(Manifest.permission.POST_NOTIFICATIONS) -> "The app may not post notifications (POST_NOTIFICATIONS not granted): Android drops it"
                Build.VERSION.SDK_INT >= 33 && targetSdk >= 33 && Manifest.permission.POST_NOTIFICATIONS !in manifestPermissions ->
                    "POST_NOTIFICATIONS is not in the manifest: Android drops it"
                channel != null && channel.importance == NotificationManager.IMPORTANCE_NONE -> "Its channel is turned off: not shown"
                else -> null
            }
            if (dropped != null) {
                witness("notification", "Notification “${title ?: text ?: key}” — $dropped", "error")
                nm.cancel(sbn.tag, sbn.id)
                keys -= key
                continue
            }
            val json = JSONObject().put("key", key).put("title", title ?: JSONObject.NULL).put("text", text ?: JSONObject.NULL)
                .put("channel", channel?.name?.toString() ?: n.channelId ?: JSONObject.NULL)
                .put("importance", channel?.importance ?: JSONObject.NULL)
                .put("tappable", n.contentIntent != null)
                .put("actions", JSONArray((n.actions ?: emptyArray()).map { it.title.toString() }))
            shade[key] = json
            witness("notification", "Notification: ${listOfNotNull(title, text).joinToString(" — ")}", extra = JSONObject(json.toString()).put("posted", true))
        }
        for (k in shade.keys.toList()) if (k !in keys) {
            shade.remove(k); notified.remove(k)
            witness("notification", "The notification was removed")
        }
    }

    /** The person taps a notification: its content intent is sent, as the shade sends it. */
    fun tapNotification(key: String) {
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val sbn = shadowOf(nm).activeNotifications.firstOrNull { "${it.tag ?: ""}#${it.id}" == key }
            ?: throw Contradicted("no notification $key in the shade")
        val n = sbn.notification
        val pi = n.contentIntent ?: throw Contradicted("the notification $key does nothing when tapped (no content intent)")
        witness("notification", "Tapped the notification “${n.extras.getCharSequence(android.app.Notification.EXTRA_TITLE) ?: key}”")
        pi.send()
        if (n.flags and android.app.Notification.FLAG_AUTO_CANCEL != 0) nm.cancel(sbn.tag, sbn.id)
        shadowOf(Looper.getMainLooper()).idle()
    }

    // ---- knobs

    /** Applies the knobs in [m] (any subset), each reaching the app as the system tells it. */
    fun set(m: JSONObject) {
        m.optJSONObject("permissions")?.let { ps ->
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
        var locationChanged = false
        m.optJSONObject("location")?.let { l ->
            if (l.has("lat") || l.has("lng")) {
                if (l.isNull("lat")) { lat = null; lng = null } else { lat = l.getDouble("lat"); lng = l.getDouble("lng") }
                locationChanged = true
            }
            if (l.has("accuracy")) { accuracy = l.getDouble("accuracy"); locationChanged = true }
            if (l.has("on")) locationOn = l.getBoolean("on")
            l.optJSONObject("providers")?.let { p -> for (k in p.keys()) if (k in providerOn) providerOn[k] = p.getBoolean(k) }
            applyLocation(deliver = locationChanged || l.has("on") || l.has("providers"))
        }
        m.optJSONObject("sensors")?.let { s ->
            val moved = HashSet<String>()
            if (s.has("pitch")) { pitch = s.getDouble("pitch"); moved += listOf("accelerometer", "magnetometer") }
            if (s.has("roll")) { roll = s.getDouble("roll"); moved += listOf("accelerometer", "magnetometer") }
            if (s.has("lux")) { lux = s.getDouble("lux"); moved += "light" }
            if (s.has("near")) { near = s.getBoolean("near"); moved += "proximity" }
            s.optJSONArray("spin")?.let { a -> spin = DoubleArray(3) { a.optDouble(it, 0.0) }; moved += "gyroscope" }
            s.optJSONObject("present")?.let { pr ->
                val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
                for (k in pr.keys()) {
                    val sensor = sensors[k] ?: continue
                    if (pr.getBoolean(k)) { if (sensorAbsent.remove(k)) shadowOf(sm).addSensor(sensor) }
                    else if (sensorAbsent.add(k)) shadowOf(sm).removeSensor(sensor)
                }
                witness("sensor", "This phone now has: ${sensors.keys.filter { it !in sensorAbsent }.joinToString().ifEmpty { "no sensors" }} — an app looks its sensors up when a screen opens")
            }
            if (s.optBoolean("shake", false)) shake()
            moved.forEach { sendSensor(it) }
        }
        m.optJSONObject("network")?.let { n ->
            if (n.has("kind")) network = n.getString("kind")
            if (n.has("metered")) metered = n.getBoolean("metered")
            applyNetwork(notify = true)
        }
        m.optJSONObject("battery")?.let { b ->
            val before = Triple(battery, plugged, saver)
            if (b.has("level")) battery = b.getInt("level").coerceIn(0, 100)
            if (b.has("plugged")) plugged = b.getString("plugged")
            if (b.has("saver")) saver = b.getBoolean("saver")
            applyBattery(before)
        }
        if (m.has("clipboard")) {
            clipSetByDevice = true
            try {
                (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager)
                    .setPrimaryClip(ClipData.newPlainText("motu", m.optString("clipboard")))
            } finally { clipSetByDevice = false }
            witness("clipboard", "The clipboard now holds “${m.optString("clipboard").take(120)}” (as if copied in another app)")
        }
        m.optJSONObject("apps")?.let { a ->
            for (id in a.keys()) {
                val app = standIns.firstOrNull { it.id == id } ?: throw Contradicted("no stand-in app '$id': ${standIns.joinToString { it.id }}")
                if (a.getBoolean(id)) { if (uninstalled.remove(id)) installApp(app) }
                else if (uninstalled.add(id)) {
                    shadowOf(context.packageManager).clearIntentFilterForActivity(app.component)
                    shadowOf(context.packageManager).removeActivity(app.component)
                    shadowOf(context.packageManager).removePackage(app.component.packageName)
                }
            }
            witness("apps", "Installed: ${standIns.filter { it.id !in uninstalled }.joinToString { it.label }.ifEmpty { "none" }}")
        }
        shadowOf(Looper.getMainLooper()).idle()
    }

    private fun shake() {
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val s = sensors["accelerometer"] ?: return
        if ("accelerometer" in sensorAbsent) return
        val base = sensorValues("accelerometer")
        for (i in 0 until 24) {
            val k = if (i % 2 == 0) 14f else -14f
            sensorTime = maxOf(sensorTime + 20_000_000L, SystemClock.elapsedRealtimeNanos())
            shadowOf(sm).sendSensorEventToListeners(SensorEventBuilder.newBuilder().setSensor(s)
                .setValues(floatArrayOf(base[0] + k, base[1] + k / 2, base[2])).setTimestamp(sensorTime)
                .setAccuracy(SensorManager.SENSOR_STATUS_ACCURACY_HIGH).build(), s)
        }
        witness("sensor", "Shook the phone (24 accelerometer readings, ±14 m/s²)")
        sendSensor("accelerometer")
    }

    private fun applyLocation(deliver: Boolean) {
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val shadow = shadowOf(lm)
        shadow.setLocationEnabled(locationOn)
        for ((p, on) in providerOn) shadow.setProviderEnabled(p, locationOn && on)
        val la = lat; val ln = lng
        if (la != null && ln != null && locationOn) {
            for ((p, on) in providerOn) if (on) shadow.setLastKnownLocation(p, Location(p).apply {
                latitude = la; longitude = ln; accuracy = this@Device.accuracy.toFloat(); time = System.currentTimeMillis()
                elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
            })
        }
        shadowOf(Looper.getMainLooper()).idle()
        if (deliver) deliverLocation()
    }

    private var netId = 100

    private fun applyNetwork(notify: Boolean) {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        val shadow = shadowOf(cm)
        val previous = cm.activeNetwork
        val callbacks = shadow.networkCallbacks.toList()
        if (notify && previous != null) callbacks.forEach { it.onLost(previous) }
        shadow.clearAllNetworks()
        if (network == "none") {
            shadow.setActiveNetworkInfo(null)
            shadow.setDefaultNetworkActive(false)
        } else {
            val type = if (network == "wifi") ConnectivityManager.TYPE_WIFI else ConnectivityManager.TYPE_MOBILE
            @Suppress("DEPRECATION")
            val info = ShadowNetworkInfo.newInstance(NetworkInfo.DetailedState.CONNECTED, type, 0, true, NetworkInfo.State.CONNECTED)
            val net = ShadowNetwork.newInstance(++netId)
            shadow.addNetwork(net, info)
            shadow.setActiveNetworkInfo(info)
            shadow.setDefaultNetworkActive(true)
            val caps = ShadowNetworkCapabilities.newInstance()
            shadowOf(caps).addTransportType(if (network == "wifi") NetworkCapabilities.TRANSPORT_WIFI else NetworkCapabilities.TRANSPORT_CELLULAR)
            shadowOf(caps).addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET)
            shadowOf(caps).addCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)
            if (!metered) shadowOf(caps).addCapability(NetworkCapabilities.NET_CAPABILITY_NOT_METERED)
            shadow.setNetworkCapabilities(net, caps)
            if (notify) callbacks.forEach { it.onAvailable(net); it.onCapabilitiesChanged(net, caps) }
        }
        if (notify) {
            @Suppress("DEPRECATION")
            context.sendBroadcast(Intent(ConnectivityManager.CONNECTIVITY_ACTION).putExtra(ConnectivityManager.EXTRA_NO_CONNECTIVITY, network == "none"))
            shadowOf(Looper.getMainLooper()).idle()
            witness("network", "The phone is now ${networkWords()} — ${callbacks.size} network callback(s) told, CONNECTIVITY_ACTION broadcast")
        }
    }

    private fun networkWords() = when (network) {
        "none" -> "offline"
        "wifi" -> "on Wi-Fi" + if (metered) " (metered)" else ""
        else -> "on mobile data" + if (metered) "" else " (unmetered)"
    }

    private fun applyBattery(previous: Triple<Int, String, Boolean>?) {
        val pluggedCode = when (plugged) { "ac" -> BatteryManager.BATTERY_PLUGGED_AC; "usb" -> BatteryManager.BATTERY_PLUGGED_USB
            "wireless" -> BatteryManager.BATTERY_PLUGGED_WIRELESS; else -> 0 }
        val status = when {
            pluggedCode != 0 && battery >= 100 -> BatteryManager.BATTERY_STATUS_FULL
            pluggedCode != 0 -> BatteryManager.BATTERY_STATUS_CHARGING
            else -> BatteryManager.BATTERY_STATUS_DISCHARGING
        }
        @Suppress("DEPRECATION")
        context.sendStickyBroadcast(Intent(Intent.ACTION_BATTERY_CHANGED)
            .putExtra(BatteryManager.EXTRA_LEVEL, battery).putExtra(BatteryManager.EXTRA_SCALE, 100)
            .putExtra(BatteryManager.EXTRA_PLUGGED, pluggedCode).putExtra(BatteryManager.EXTRA_STATUS, status)
            .putExtra(BatteryManager.EXTRA_HEALTH, BatteryManager.BATTERY_HEALTH_GOOD).putExtra(BatteryManager.EXTRA_PRESENT, true)
            .putExtra(BatteryManager.EXTRA_TEMPERATURE, 290).putExtra(BatteryManager.EXTRA_VOLTAGE, 3900)
            .putExtra(BatteryManager.EXTRA_TECHNOLOGY, "Li-ion"))
        val bm = context.getSystemService(Context.BATTERY_SERVICE) as BatteryManager
        shadowOf(bm).setIntProperty(BatteryManager.BATTERY_PROPERTY_CAPACITY, battery)
        shadowOf(bm).setIsCharging(pluggedCode != 0)
        val pm = context.getSystemService(Context.POWER_SERVICE) as PowerManager
        shadowOf(pm).setIsPowerSaveMode(saver)
        if (previous == null) return
        val sent = arrayListOf("BATTERY_CHANGED")
        fun send(action: String) { context.sendBroadcast(Intent(action)); sent += action.substringAfterLast('.') }
        val (lvl, plug, sav) = previous
        // Android's thresholds: low at 15 %, okay again above 20 %.
        if (lvl > 15 && battery <= 15) send(Intent.ACTION_BATTERY_LOW)
        if (lvl <= 20 && battery > 20) send(Intent.ACTION_BATTERY_OKAY)
        if (plug == "none" && plugged != "none") send(Intent.ACTION_POWER_CONNECTED)
        if (plug != "none" && plugged == "none") send(Intent.ACTION_POWER_DISCONNECTED)
        if (sav != saver) send(PowerManager.ACTION_POWER_SAVE_MODE_CHANGED)
        shadowOf(Looper.getMainLooper()).idle()
        witness("battery", "Battery ${battery} %, ${if (plugged == "none") "unplugged" else "charging ($plugged)"}${if (saver) ", battery saver on" else ""} — ${sent.joinToString()} sent")
    }

    // ---- what the page shows: the knobs' values, and what the app is listening to

    fun state(): JSONObject {
        if (!installed) return JSONObject()
        val o = JSONObject()
        val perms = JSONArray()
        for (p in requested()) perms.put(JSONObject().put("name", p).put("short", p.substringAfterLast('.')).put("group", groupOf(p))
            .put("state", grantOf(p).name.lowercase().replace('_', '-')))
        o.put("permissions", perms)
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val listening = JSONArray()
        for (p in providerOn.keys + LocationManager.FUSED_PROVIDER + LocationManager.PASSIVE_PROVIDER) {
            val n = shadowOf(lm).getLocationUpdateListeners(p).size
            if (n > 0) listening.put(JSONObject().put("provider", p).put("listeners", n)
                .put("intervalMs", shadowOf(lm).getLocationRequests(p).firstOrNull()?.intervalMillis ?: JSONObject.NULL))
        }
        o.put("location", JSONObject().put("lat", lat ?: JSONObject.NULL).put("lng", lng ?: JSONObject.NULL).put("accuracy", accuracy)
            .put("on", locationOn).put("providers", JSONObject(providerOn as Map<*, *>)).put("listening", listening)
            .put("precise", isGranted(Manifest.permission.ACCESS_FINE_LOCATION)).put("granted", locationGranted()))
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val ss = JSONArray()
        for ((name, s) in sensors) {
            val listeners = shadowOf(sm).listeners.count { shadowOf(sm).hasListener(it, s) }
            ss.put(JSONObject().put("name", name).put("present", name !in sensorAbsent).put("listeners", listeners)
                .put("values", JSONArray(sensorValues(name).map { Math.round(it * 100) / 100.0 })))
        }
        o.put("sensors", JSONObject().put("list", ss).put("pitch", pitch).put("roll", roll).put("lux", lux).put("near", near)
            .put("spin", JSONArray(spin.toList())))
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        o.put("network", JSONObject().put("kind", network).put("metered", metered).put("callbacks", shadowOf(cm).networkCallbacks.size)
            .put("receivers", receiversFor(ConnectivityManager.CONNECTIVITY_ACTION)))
        o.put("battery", JSONObject().put("level", battery).put("plugged", plugged).put("saver", saver)
            .put("receivers", receiversFor(Intent.ACTION_BATTERY_CHANGED) + receiversFor(Intent.ACTION_BATTERY_LOW) + receiversFor(Intent.ACTION_POWER_CONNECTED)))
        val cb = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
        o.put("clipboard", cb.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString() ?: JSONObject.NULL)
        o.put("apps", JSONArray().also { a -> standIns.forEach { a.put(JSONObject().put("id", it.id).put("label", it.label).put("installed", it.id !in uninstalled)) } })
        o.put("notifications", JSONArray(shade.values.map { JSONObject(it.toString()) }))
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) o.put("channels", JSONArray(nm.notificationChannels.map { JSONObject().put("id", it.id).put("name", it.name.toString()).put("importance", it.importance) }))
        o.put("vibrator", true)
        o.put("app", appLabel)
        return o
    }

    private fun receiversFor(action: String): Int =
        shadowOf(context).registeredReceivers.count { it.intentFilter?.hasAction(action) == true }
}
