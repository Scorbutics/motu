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
 * The phone's CLIPBOARD: what the app copies is witnessed (a sensitive clip as •••); what the person
 * copies elsewhere — a knob, or the share sheet's Copy — is set here without being reported as the app's.
 */
internal class DeviceClipboard(private val scope: DeviceScope) {
    private val context get() = scope.context
    private fun witness(service: String, text: String, level: String = "info", extra: JSONObject? = null) = scope.witness(service, text, level, extra)
    private val manager get() = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
    private var clipSetByDevice = false

    fun install() {
        (context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager).addPrimaryClipChangedListener {
            if (clipSetByDevice) return@addPrimaryClipChangedListener
            val cm = context.getSystemService(Context.CLIPBOARD_SERVICE) as ClipboardManager
            val clip = cm.primaryClip
            val text = clip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString() ?: ""
            val sensitive = clip?.description?.extras?.getBoolean("android.content.extra.IS_SENSITIVE") == true
            witness("clipboard", if (sensitive) "Copied to the clipboard (marked sensitive: shown as •••)" else "Copied to the clipboard: “${text.take(200)}”",
                extra = JSONObject().put("text", if (sensitive) JSONObject.NULL else text).put("sensitive", sensitive))
        }
    }

    /** Text copied by someone other than the app. */
    fun set(text: String, label: String? = null) {
        clipSetByDevice = true
        try { manager.setPrimaryClip(ClipData.newPlainText(label, text)) } finally { clipSetByDevice = false }
    }

    fun state(): Any = manager.primaryClip?.takeIf { it.itemCount > 0 }?.getItemAt(0)?.coerceToText(context)?.toString() ?: JSONObject.NULL
}
