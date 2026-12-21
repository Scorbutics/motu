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
 * The phone's SENSORS: how it is held (pitch, roll), the light, what is near the screen, how it spins,
 * and which sensors it has at all. A change reaches every listener as sensor events; an app that starts
 * listening is witnessed, and gets the current reading at once, as a sensor delivers it.
 */
internal class DeviceSensors(private val scope: DeviceScope) {
    private val context get() = scope.context
    private fun witness(service: String, text: String, level: String = "info", extra: JSONObject? = null) = scope.witness(service, text, level, extra)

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

    fun install() {
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        for ((name, type) in sensorTypes) {
            val s = ShadowSensor.newInstance(type)
            if (type == Sensor.TYPE_PROXIMITY) shadowOf(s).setMaximumRange(5f)
            sensors[name] = s
            shadowOf(sm).addSensor(s)
        }
    }

    /** A fresh install: the app's listeners are gone with it. */
    fun reset() = seenListeners.clear()

    private val seenListeners = HashSet<Int>()

    fun observe() {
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

    /** `{ pitch, roll, lux, near, spin: [x,y,z], present: { "<sensor>": bool }, shake }`: any subset. */
    fun set(s: JSONObject) {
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

    fun state(): JSONObject {
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val ss = JSONArray()
        for ((name, s) in sensors) {
            val listeners = shadowOf(sm).listeners.count { shadowOf(sm).hasListener(it, s) }
            ss.put(JSONObject().put("name", name).put("present", name !in sensorAbsent).put("listeners", listeners)
                .put("values", JSONArray(sensorValues(name).map { Math.round(it * 100) / 100.0 })))
        }
        return JSONObject().put("list", ss).put("pitch", pitch).put("roll", roll).put("lux", lux).put("near", near)
            .put("spin", JSONArray(spin.toList()))
    }
}
