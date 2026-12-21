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
 * What the app PLAYS: every AudioTrack — its own, or OpenSL ES's and AAudio's (Ndk) — counted as it is
 * written, and said once when it starts playing and once when it stops, with how long and how loud.
 */
internal class AudioWitness(private val scope: DeviceScope) {
    private fun witness(service: String, text: String, level: String = "info", extra: JSONObject? = null) = scope.witness(service, text, level, extra)

    fun install() = ShadowAudioTrack.addAudioDataListener(audioListener)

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

    fun observe() {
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
}

/** What the app VIBRATED: a duration, a pattern or an effect's segments, in on/off steps. */
internal class VibrationWitness(private val scope: DeviceScope) {
    private fun witness(service: String, text: String, level: String = "info", extra: JSONObject? = null) = scope.witness(service, text, level, extra)

    fun install() = resetVibrator()

    private fun resetVibrator() {
        try {
            val c = ShadowVibrator::class.java
            c.getDeclaredField("milliseconds").apply { isAccessible = true }.setLong(null, -1L)
            c.getDeclaredField("pattern").apply { isAccessible = true }.set(null, null)
            (c.getDeclaredField("vibrationEffectSegments").apply { isAccessible = true }.get(null) as MutableList<*>).clear()
            (c.getDeclaredField("primitiveEffects").apply { isAccessible = true }.get(null) as MutableList<*>).clear()
        } catch (e: Throwable) { }
    }

    fun observe() {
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
}

/**
 * The notification SHADE: what the app posts, said as a person sees it — or why Android drops it (no
 * channel, no POST_NOTIFICATIONS) — and the person's tap on one.
 */
internal class NotificationShade(private val scope: DeviceScope, private val permissions: DevicePermissions) {
    private val context get() = scope.context
    private fun witness(service: String, text: String, level: String = "info", extra: JSONObject? = null) = scope.witness(service, text, level, extra)
    private val targetSdk get() = scope.targetSdk

    /** A fresh install: the app's notifications go with it. */
    fun reset() {
        (context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager).cancelAll()
        notified.clear()
        shade.clear()
    }

    private val notified = HashMap<String, Any>()
    private val shade = LinkedHashMap<String, JSONObject>()

    fun observe() {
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
                Build.VERSION.SDK_INT >= 33 && targetSdk >= 33 && Manifest.permission.POST_NOTIFICATIONS in permissions.manifest &&
                    !permissions.isGranted(Manifest.permission.POST_NOTIFICATIONS) -> "The app may not post notifications (POST_NOTIFICATIONS not granted): Android drops it"
                Build.VERSION.SDK_INT >= 33 && targetSdk >= 33 && Manifest.permission.POST_NOTIFICATIONS !in permissions.manifest ->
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

    fun state(o: JSONObject) {
        o.put("notifications", JSONArray(shade.values.map { JSONObject(it.toString()) }))
        val nm = context.getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        if (Build.VERSION.SDK_INT >= 26) o.put("channels", JSONArray(nm.notificationChannels.map { JSONObject().put("id", it.id).put("name", it.name.toString()).put("importance", it.importance) }))
    }
}
