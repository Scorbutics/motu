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
 * The phone's NETWORK and BATTERY: Wi-Fi, mobile data or none, metered or not; the battery's level,
 * what it is plugged into, battery saver. A change reaches the app as the system tells it: network
 * callbacks and CONNECTIVITY_ACTION, the sticky BATTERY_CHANGED and its threshold broadcasts.
 */
internal class DevicePower(private val scope: DeviceScope) {
    private val context get() = scope.context
    private fun witness(service: String, text: String, level: String = "info", extra: JSONObject? = null) = scope.witness(service, text, level, extra)

    private var network = "wifi"
    private var metered = false
    private var battery = 80
    private var plugged = "none"
    private var saver = false

    fun install() {
        applyNetwork(notify = false)
        applyBattery(previous = null)
    }

    /** `{ kind: wifi|mobile|none, metered }`: any subset. */
    fun setNetwork(n: JSONObject) {
        if (n.has("kind")) network = n.getString("kind")
        if (n.has("metered")) metered = n.getBoolean("metered")
        applyNetwork(notify = true)
    }

    /** `{ level, plugged: none|ac|usb|wireless, saver }`: any subset. */
    fun setBattery(b: JSONObject) {
        val before = Triple(battery, plugged, saver)
        if (b.has("level")) battery = b.getInt("level").coerceIn(0, 100)
        if (b.has("plugged")) plugged = b.getString("plugged")
        if (b.has("saver")) saver = b.getBoolean("saver")
        applyBattery(before)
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

    fun networkState(): JSONObject {
        val cm = context.getSystemService(Context.CONNECTIVITY_SERVICE) as ConnectivityManager
        return JSONObject().put("kind", network).put("metered", metered).put("callbacks", shadowOf(cm).networkCallbacks.size)
            .put("receivers", receiversFor(ConnectivityManager.CONNECTIVITY_ACTION))
    }

    fun batteryState(): JSONObject = JSONObject().put("level", battery).put("plugged", plugged).put("saver", saver)
        .put("receivers", receiversFor(Intent.ACTION_BATTERY_CHANGED) + receiversFor(Intent.ACTION_BATTERY_LOW) + receiversFor(Intent.ACTION_POWER_CONNECTED))

    private fun receiversFor(action: String): Int =
        shadowOf(context).registeredReceivers.count { it.intentFilter?.hasAction(action) == true }
}
