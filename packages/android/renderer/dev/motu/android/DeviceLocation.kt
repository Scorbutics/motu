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
 * Where the phone is: a position and its accuracy, whether location is on, and each provider. A change
 * reaches the app as the system tells it — a fix to its listeners, its last known location — and only
 * if it holds a location permission (approximate: a position good to about 2 km).
 */
internal class DeviceLocation(private val scope: DeviceScope, private val permissions: DevicePermissions) {
    private val context get() = scope.context
    private fun witness(service: String, text: String, level: String = "info", extra: JSONObject? = null) = scope.witness(service, text, level, extra)

    private var lat: Double? = null
    private var lng: Double? = null
    private var accuracy = 8.0
    private var locationOn = true
    private val providerOn = linkedMapOf(LocationManager.GPS_PROVIDER to true, LocationManager.NETWORK_PROVIDER to true)

    /** A fresh install: the app's listeners are gone with it. */
    fun reset() = seenLocationListeners.clear()

    private val seenLocationListeners = HashSet<Int>()

    fun observe() {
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

    private fun locationGranted() = permissions.isGranted(Manifest.permission.ACCESS_FINE_LOCATION) || permissions.isGranted(Manifest.permission.ACCESS_COARSE_LOCATION)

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
        val precise = permissions.isGranted(Manifest.permission.ACCESS_FINE_LOCATION)
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        for ((provider, on) in providerOn) {
            if (!on) continue
            val l = Location(provider).apply {
                // Approximate location: Android hands out a position good to about 2 km.
                latitude = if (precise) la else Math.round(la * 50) / 50.0
                longitude = if (precise) ln else Math.round(ln * 50) / 50.0
                accuracy = if (precise) this@DeviceLocation.accuracy.toFloat() else 2000f
                time = System.currentTimeMillis()
                elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
            }
            shadowOf(lm).simulateLocation(l)
        }
        shadowOf(Looper.getMainLooper()).idle()
    }

    fun applyLocation(deliver: Boolean) {
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val shadow = shadowOf(lm)
        shadow.setLocationEnabled(locationOn)
        for ((p, on) in providerOn) shadow.setProviderEnabled(p, locationOn && on)
        val la = lat; val ln = lng
        if (la != null && ln != null && locationOn) {
            for ((p, on) in providerOn) if (on) shadow.setLastKnownLocation(p, Location(p).apply {
                latitude = la; longitude = ln; accuracy = this@DeviceLocation.accuracy.toFloat(); time = System.currentTimeMillis()
                elapsedRealtimeNanos = SystemClock.elapsedRealtimeNanos()
            })
        }
        shadowOf(Looper.getMainLooper()).idle()
        if (deliver) deliverLocation()
    }

    /** `{ lat, lng, accuracy, on, providers: { gps, network } }`: any subset. */
    fun set(l: JSONObject) {
        var locationChanged = false
        if (l.has("lat") || l.has("lng")) {
            if (l.isNull("lat")) { lat = null; lng = null } else { lat = l.getDouble("lat"); lng = l.getDouble("lng") }
            locationChanged = true
        }
        if (l.has("accuracy")) { accuracy = l.getDouble("accuracy"); locationChanged = true }
        if (l.has("on")) locationOn = l.getBoolean("on")
        l.optJSONObject("providers")?.let { p -> for (k in p.keys()) if (k in providerOn) providerOn[k] = p.getBoolean(k) }
        applyLocation(deliver = locationChanged || l.has("on") || l.has("providers"))
    }

    fun state(): JSONObject {
        val lm = context.getSystemService(Context.LOCATION_SERVICE) as LocationManager
        val listening = JSONArray()
        for (p in providerOn.keys + LocationManager.FUSED_PROVIDER + LocationManager.PASSIVE_PROVIDER) {
            val n = shadowOf(lm).getLocationUpdateListeners(p).size
            if (n > 0) listening.put(JSONObject().put("provider", p).put("listeners", n)
                .put("intervalMs", shadowOf(lm).getLocationRequests(p).firstOrNull()?.intervalMillis ?: JSONObject.NULL))
        }
        return JSONObject().put("lat", lat ?: JSONObject.NULL).put("lng", lng ?: JSONObject.NULL).put("accuracy", accuracy)
            .put("on", locationOn).put("providers", JSONObject(providerOn as Map<*, *>)).put("listening", listening)
            .put("precise", permissions.isGranted(Manifest.permission.ACCESS_FINE_LOCATION)).put("granted", locationGranted())
    }
}
