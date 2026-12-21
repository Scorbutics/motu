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
import java.io.File
import java.io.FileInputStream
import java.io.FileOutputStream
import java.nio.ByteBuffer
import dev.motu.android.Device.Answer
import dev.motu.android.Device.Pending

/**
 * The OTHER apps on the phone and what the system shows when the app hands it an Intent: stand-ins
 * generic by name (Mail, Messages, Files, …) installed with the intent filters their kind of app
 * declares, the share sheet, "Open with", the camera and the file or photo picker. An Intent resolves,
 * or does not, by Android's own matching.
 */
internal class DeviceApps(private val scope: DeviceScope, private val permissions: DevicePermissions, private val clipboard: DeviceClipboard) {
    private val context get() = scope.context
    private fun witness(service: String, text: String, level: String = "info", extra: JSONObject? = null) = scope.witness(service, text, level, extra)
    private val targetSdk get() = scope.targetSdk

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

    /** The system's own chooser and permission dialog, and every stand-in: once, as a phone is set up. */
    fun install() {
        val pm = shadowOf(context.packageManager)
        pm.addActivityIfNotPresent(chooser).apply { exported = true }
        pm.addIntentFilterForActivity(chooser, filter(Intent.ACTION_CHOOSER))
        pm.addActivityIfNotPresent(permissionController).apply { exported = true }
        pm.addIntentFilterForActivity(permissionController, filter(Device.REQUEST_PERMISSIONS))
        standIns.forEach(::installApp)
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
        Pending(scope.nextId(), JSONObject().put("kind", "open").put("app", app.label), stops = true) { _, _ -> opened(app, intent, requestCode) }

    private fun resolver(intent: Intent, requestCode: Int?, apps: List<StandIn>): Pending {
        val json = JSONObject().put("kind", "resolver").put("title", "Open with").put("intent", intentJson(intent))
            .put("targets", JSONArray().also { a -> apps.forEach { a.put(JSONObject().put("id", it.id).put("label", it.label)) } })
        return Pending(scope.nextId(), json, stops = false) { m, _ ->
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
        return Pending(scope.nextId(), json, stops = false) { m, _ ->
            val choice = m.optString("choice")
            val app = apps.firstOrNull { it.id == choice }
            when {
                choice == "copy" && text != null -> {
                    clipboard.set(text)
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
        if (Manifest.permission.CAMERA in permissions.manifest && !permissions.isGranted(Manifest.permission.CAMERA)) {
            // Documented for IMAGE_CAPTURE: an app that DECLARES CAMERA must hold it to use the camera app.
            witness("camera", "The app declares CAMERA and does not hold it: on a phone this startActivity throws SecurityException", "error")
        }
        val json = JSONObject().put("kind", "camera").put("app", camera.label).put("video", video)
            .put("output", output?.toString() ?: JSONObject.NULL)
        witness("camera", "The app opened the camera${if (output != null) ", to write to $output" else " (no EXTRA_OUTPUT: a small thumbnail comes back in “data”)"}")
        return Pending(scope.nextId(), json, stops = true) { m, _ ->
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

    // A picked file comes in pieces (`app upload`: `upload` its id, `offset`, `data` in base64), each appended to a file of
    // the renderer's own, outside the app's storage; the pick's answer then names it. A game's archive is hundreds of MB:
    // as one base64 string in one message it took the in-browser renderer's whole memory.
    private val uploads: File by lazy { java.nio.file.Files.createTempDirectory("motu-picked").toFile() }

    private fun uploaded(id: String): File {
        if (!id.matches(Regex("[A-Za-z0-9_-]{1,64}"))) throw Contradicted("upload id '$id': letters, digits, - and _ only")
        return File(uploads, id)
    }

    fun upload(m: JSONObject) {
        val file = uploaded(m.getString("upload"))
        val offset = m.getLong("offset")
        if (offset == 0L) file.delete()
        if (file.length() != offset) throw Contradicted("upload ${file.name}: piece at $offset, ${file.length()} bytes so far")
        FileOutputStream(file, true).use { it.write(Base64.decode(m.optString("data"), Base64.DEFAULT)) }
    }

    private fun pick(intent: Intent, requestCode: Int?, started: Intent = intent): Pending {
        val multiple = intent.getBooleanExtra(Intent.EXTRA_ALLOW_MULTIPLE, false) ||
            (intent.action == MediaStore.ACTION_PICK_IMAGES && intent.getIntExtra(MediaStore.EXTRA_PICK_IMAGES_MAX, 1) > 1)
        val types = intent.getStringArrayExtra(Intent.EXTRA_MIME_TYPES)?.toList() ?: listOfNotNull(intent.type)
        val app = handlers(intent).first()
        val json = JSONObject().put("kind", "pick").put("app", app.label).put("multiple", multiple)
            .put("types", JSONArray(types.ifEmpty { listOf("*/*") })).put("action", intent.action)
        witness("pick", "The app asked to pick ${if (multiple) "files" else "a file"} (${types.ifEmpty { listOf("*/*") }.joinToString()}) — ${app.label} opened")
        return Pending(scope.nextId(), json, stops = true) { m, _ ->
            val files = m.optJSONArray("files")
            if (m.optString("choice") != "pick" || files == null || files.length() == 0) {
                witness("pick", "Nothing picked")
                return@Pending Answer(deliver = returnResult(requestCode, started, Activity.RESULT_CANCELED, null))
            }
            // Uploads no answer names any more: an earlier pick's, done with.
            val named = (0 until files.length()).mapNotNull { files.getJSONObject(it).optString("upload").ifEmpty { null } }.toSet()
            uploads.listFiles()?.filter { it.name !in named }?.forEach { it.delete() }
            val uris = (0 until files.length()).map { i ->
                val f = files.getJSONObject(i)
                val uri = Uri.parse("content://dev.motu.device.media/picked/${++picked}/${Uri.encode(f.optString("name", "file"))}")
                val upload = f.optString("upload").ifEmpty { null }
                if (upload != null) {
                    // Sent in pieces (upload()): read from its file, never held whole.
                    val file = uploaded(upload)
                    if (f.has("size") && file.length() != f.getLong("size"))
                        throw Contradicted("picked ${f.optString("name")}: ${file.length()} bytes arrived of ${f.getLong("size")}")
                    shadowOf(context.contentResolver).registerInputStreamSupplier(uri) { FileInputStream(file) }
                } else {
                    val bytes = Base64.decode(f.getString("data").substringAfter("base64,"), Base64.DEFAULT)
                    shadowOf(context.contentResolver).registerInputStreamSupplier(uri) { bytes.inputStream() }
                }
                uri
            }
            val data = Intent().setData(uris.first()).addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION)
            if (uris.size > 1) data.clipData = ClipData.newRawUri(null, uris.first()).also { c -> uris.drop(1).forEach { c.addItem(ClipData.Item(it)) } }
            witness("pick", "Picked ${uris.size} file(s): ${uris.joinToString { it.lastPathSegment ?: "" }}")
            Answer(deliver = returnResult(requestCode, started, Activity.RESULT_OK, data))
        }
    }

    /** Installs or uninstalls stand-ins: `{ "<id>": true|false }`. */
    fun set(a: JSONObject) {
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

    fun state(): JSONArray = JSONArray().also { a -> standIns.forEach { a.put(JSONObject().put("id", it.id).put("label", it.label).put("installed", it.id !in uninstalled)) } }
}
