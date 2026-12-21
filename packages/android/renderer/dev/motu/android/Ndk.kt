package dev.motu.android

import android.app.Activity
import android.app.Application
import android.content.Context
import android.content.res.AssetManager
import android.content.res.Configuration
import android.graphics.Bitmap
import android.graphics.ColorSpace
import android.hardware.display.DisplayManager
import android.media.AudioAttributes
import android.media.AudioFormat
import android.media.AudioTrack
import android.hardware.Sensor
import android.hardware.SensorEvent
import android.hardware.SensorEventListener
import android.hardware.SensorManager
import android.os.Build
import android.os.Handler
import android.os.Looper
import android.view.Choreographer
import android.view.InputEvent
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.Surface
import android.view.SurfaceView
import android.view.View
import android.view.ViewGroup
import android.view.inputmethod.InputMethodManager
import androidx.test.core.app.ApplicationProvider
import java.io.IOException
import java.nio.ByteBuffer
import java.util.WeakHashMap

/**
 * The Java half of motu's NDK layer (the C files in native/, loaded as libandroid and liblog for the app's native code).
 * Each NDK family answers from the renderer's own Android: assets from the app's AssetManager, the
 * configuration from its Resources, sensors from its SensorManager, a native window from the Surface it
 * wraps, frames from its Choreographer, bitmaps from the Bitmap itself, sound through its AudioTracks. Called from native code — any thread — through JNI; nothing here keeps a model of its own.
 */
object Ndk {
    private val app: Application get() = ApplicationProvider.getApplicationContext()
    private val main by lazy { Handler(Looper.getMainLooper()) }

    // ---- AAssetManager

    @JvmStatic fun assetBytes(am: AssetManager, name: String): ByteArray? =
        try { am.open(name).use { it.readBytes() } } catch (e: IOException) { null }

    /** AAssetDir lists FILES only, as on Android: a name that opens is a file, one that lists is a folder. */
    @JvmStatic fun assetFiles(am: AssetManager, dir: String): Array<String> =
        (am.list(dir) ?: emptyArray()).filter { name ->
            try { am.open(if (dir.isEmpty()) name else "$dir/$name").close(); true } catch (e: IOException) { false }
        }.toTypedArray()

    // ---- AConfiguration: the order of ndk/asset.c's AConfiguration ints, then language and country.

    @JvmStatic fun configuration(am: AssetManager?): IntArray {
        val c: Configuration = app.resources.configuration
        val locale = c.locales[0]
        fun two(s: String) = intArrayOf(s.getOrElse(0) { '\u0000' }.code, s.getOrElse(1) { '\u0000' }.code)
        return intArrayOf(
            c.mcc, c.mnc, c.orientation, c.touchscreen, c.densityDpi, c.keyboard, c.navigation,
            c.keyboardHidden, c.navigationHidden, Build.VERSION.SDK_INT,
            c.screenLayout and Configuration.SCREENLAYOUT_SIZE_MASK,
            (c.screenLayout and Configuration.SCREENLAYOUT_LONG_MASK) shr 4,
            c.uiMode and Configuration.UI_MODE_TYPE_MASK,
            (c.uiMode and Configuration.UI_MODE_NIGHT_MASK) shr 4,
            c.screenWidthDp, c.screenHeightDp, c.smallestScreenWidthDp,
            (c.screenLayout and Configuration.SCREENLAYOUT_LAYOUTDIR_MASK) shr 6,
            (c.screenLayout and Configuration.SCREENLAYOUT_ROUND_MASK) shr 8,
            c.colorMode and Configuration.COLOR_MODE_WIDE_COLOR_GAMUT_MASK,
            (c.colorMode and Configuration.COLOR_MODE_HDR_MASK) shr 2,
        ) + two(locale.language) + two(locale.country)
    }

    // ---- AInputEvent: ndk/input.c's field order.

    @JvmStatic fun motionEvent(e: MotionEvent): IntArray = intArrayOf(
        2 /* AINPUT_EVENT_TYPE_MOTION */, e.deviceId, e.source, 0 /* the display: one, the default */, e.action, e.flags, e.metaState,
        e.buttonState, e.edgeFlags, e.actionButton, 0, 0, 0, e.classification, e.pointerCount)

    @JvmStatic fun keyEvent(e: KeyEvent): IntArray = intArrayOf(
        1 /* AINPUT_EVENT_TYPE_KEY */, e.deviceId, e.source, 0, e.action, e.flags, e.metaState,
        0, 0, 0, e.keyCode, e.scanCode, e.repeatCount, 0, 0)

    /** Down and event time, in nanoseconds as the NDK reports them. */
    @JvmStatic fun eventTimes(e: InputEvent): LongArray = when (e) {
        is MotionEvent -> longArrayOf(e.downTime * 1_000_000, e.eventTime * 1_000_000)
        is KeyEvent -> longArrayOf(e.downTime * 1_000_000, e.eventTime * 1_000_000)
        else -> longArrayOf(0, 0)
    }

    /** x/y offset (raw − window), x/y precision, then per pointer: id, tool type, its 48 axes. */
    @JvmStatic fun motionAxes(e: InputEvent): FloatArray {
        if (e !is MotionEvent) return FloatArray(4)
        val out = FloatArray(4 + e.pointerCount * 50)
        out[0] = e.rawX - e.x; out[1] = e.rawY - e.y; out[2] = e.xPrecision; out[3] = e.yPrecision
        for (p in 0 until e.pointerCount) {
            val at = 4 + p * 50
            out[at] = e.getPointerId(p).toFloat(); out[at + 1] = e.getToolType(p).toFloat()
            for (axis in 0 until 48) out[at + 2 + axis] = e.getAxisValue(axis, p)
        }
        return out
    }

    // ---- ANativeWindow

    private val sizes = WeakHashMap<Surface, IntArray>()

    /** What made a Surface says how big it is (a SurfaceView's lifecycle, when the renderer runs one). */
    @JvmStatic fun declareSize(surface: Surface, width: Int, height: Int) { synchronized(sizes) { sizes[surface] = intArrayOf(width, height) } }

    /** A Surface's size: declared, or its SurfaceView's (a SurfaceView's buffers are its own size); {-1, -1}: nobody's. */
    @JvmStatic fun surfaceSize(surface: Surface): IntArray {
        synchronized(sizes) { sizes[surface] }?.let { return it }
        SurfaceLayers.size(surface)?.let { return it }
        val field = SurfaceView::class.java.getDeclaredField("mSurface").apply { isAccessible = true }
        fun find(v: View): SurfaceView? = when {
            v is SurfaceView && field.get(v) === surface -> v
            v is ViewGroup -> (0 until v.childCount).firstNotNullOfOrNull { find(v.getChildAt(it)) }
            else -> null
        }
        return rootViews().firstNotNullOfOrNull { find(it) }?.let { intArrayOf(it.width, it.height) } ?: intArrayOf(-1, -1)
    }

    private fun rootViews(): List<View> = try {
        val global = Class.forName("android.view.WindowManagerGlobal")
        val instance = global.getMethod("getInstance").invoke(null)
        @Suppress("UNCHECKED_CAST")
        (global.getDeclaredField("mViews").apply { isAccessible = true }.get(instance) as List<View>).toList()
    } catch (e: ReflectiveOperationException) { emptyList() }

    /** Whether a Bitmap's ARGB_8888 memory is B first (Skia's native order on the host), where Android's RGBA_8888 buffers are R first. */
    @JvmStatic fun bitmapSwapsRB(): Boolean = swapsRB

    private val swapsRB: Boolean by lazy {
        val probe = Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
        probe.setPixel(0, 0, android.graphics.Color.RED)
        val bytes = ByteBuffer.allocate(4)
        probe.copyPixelsToBuffer(bytes)
        probe.recycle()
        bytes.get(0).toInt() == 0 && bytes.get(2).toInt() != 0
    }

    /** ANativeWindow_unlockAndPost: the CPU buffer, drawn into the Surface by the framework's own lockCanvas. */
    @JvmStatic fun post(surface: Surface, pixels: ByteBuffer, width: Int, height: Int, format: Int): Boolean = try {
        // A SurfaceView's queue of this renderer takes the frame as it is, as its compositor takes a buffer.
        if (format != 4 && SurfaceLayers.post(surface, pixels, width, height)) true else postDrawn(surface, pixels, width, height, format)
    } catch (e: Exception) { android.util.Log.w("motu-native", "ANativeWindow_unlockAndPost: $e"); false }

    private fun postDrawn(surface: Surface, pixels: ByteBuffer, width: Int, height: Int, format: Int): Boolean {
        val bitmap = Bitmap.createBitmap(width, height, if (format == 4) Bitmap.Config.RGB_565 else Bitmap.Config.ARGB_8888)
        bitmap.copyPixelsFromBuffer(pixels)
        val canvas = surface.lockCanvas(null)
        try { canvas.drawBitmap(bitmap, 0f, 0f, null) } finally { surface.unlockCanvasAndPost(canvas) }
        bitmap.recycle()
        return true
    }

    // ---- AndroidBitmap (libjnigraphics): the app's Bitmap — its config, its color space, its compress.

    private val bitmapFormats = mapOf("ARGB_8888" to 1, "RGB_565" to 4, "ARGB_4444" to 7, "ALPHA_8" to 8,
        "RGBA_F16" to 9, "RGBA_1010102" to 10, "HARDWARE" to 1)

    /** width, height, row bytes, ANDROID_BITMAP_FORMAT_*, flags (alpha, IS_HARDWARE); null when it is no live Bitmap. */
    @JvmStatic fun bitmapInfo(o: Any?): IntArray? {
        val b = o as? Bitmap ?: return null
        if (b.isRecycled) return null
        val alpha = when { !b.hasAlpha() -> 1; b.isPremultiplied -> 0; else -> 2 }
        val hardware = if (b.config?.name == "HARDWARE") Int.MIN_VALUE else 0
        return intArrayOf(b.width, b.height, b.rowBytes, bitmapFormats[b.config?.name] ?: 0, alpha or hardware)
    }

    /** The Bitmap's ColorSpace as Android names it to native code (ColorSpace.getDataSpace, API 33); 0: unknown. */
    @JvmStatic fun bitmapDataSpace(o: Any?): Int {
        val cs = (o as? Bitmap)?.colorSpace ?: return 0
        return try { ColorSpace::class.java.getMethod("getDataSpace").invoke(cs) as Int } catch (e: ReflectiveOperationException) { 0 }
    }

    /** lockPixels / unlockPixels: the Bitmap's memory to [buffer], or back (an immutable Bitmap keeps its own). */
    @JvmStatic fun bitmapPixels(o: Any?, buffer: ByteBuffer, toBitmap: Boolean): Boolean {
        val b = o as? Bitmap ?: return false
        if (b.isRecycled) return false
        buffer.rewind()
        if (!toBitmap) b.copyPixelsToBuffer(buffer) else if (b.isMutable) b.copyPixelsFromBuffer(buffer)
        return true
    }

    /** AndroidBitmap_compress: [pixels] (Android's layout, R first) as a Bitmap, through Bitmap.compress. */
    @JvmStatic fun bitmapCompress(info: IntArray, dataSpace: Int, pixels: ByteBuffer, format: Int, quality: Int): ByteArray? {
        val (width, height, stride, pixelFormat, flags) = info.toList()
        val config = when (pixelFormat) {
            1 -> Bitmap.Config.ARGB_8888; 4 -> Bitmap.Config.RGB_565; 8 -> Bitmap.Config.ALPHA_8; 9 -> Bitmap.Config.RGBA_F16
            else -> return null
        }
        val compress = when (format) { 0 -> "JPEG"; 1 -> "PNG"; 3 -> "WEBP_LOSSY"; 4 -> "WEBP_LOSSLESS"; else -> return null }
        val colorSpace = (if (dataSpace == 0) null else try {
            ColorSpace::class.java.getMethod("getFromDataSpace", Int::class.javaPrimitiveType).invoke(null, dataSpace) as ColorSpace?
        } catch (e: ReflectiveOperationException) { null }) ?: ColorSpace.get(ColorSpace.Named.SRGB)
        val alpha = flags and 3
        val bitmap = Bitmap.createBitmap(width, height, config, alpha != 1, colorSpace)
        if (alpha == 2) bitmap.isPremultiplied = false
        // The caller's rows are [stride] apart; the Bitmap's are its own row bytes.
        val rows = ByteBuffer.allocate(bitmap.rowBytes * height)
        val row = ByteArray(minOf(stride, bitmap.rowBytes))
        for (y in 0 until height) { pixels.position(y * stride); pixels.get(row); rows.position(y * bitmap.rowBytes); rows.put(row) }
        if (config == Bitmap.Config.ARGB_8888 && bitmapSwapsRB()) {
            val a = rows.array()
            for (i in 0 until a.size - 3 step 4) { val t = a[i]; a[i] = a[i + 2]; a[i + 2] = t }
        }
        rows.rewind()
        bitmap.copyPixelsFromBuffer(rows)
        val out = java.io.ByteArrayOutputStream()
        val ok = bitmap.compress(Bitmap.CompressFormat.valueOf(compress), quality, out)
        bitmap.recycle()
        return if (ok) out.toByteArray() else null
    }

    // ---- System properties: what the app's Java side reads (android.os.SystemProperties, hidden API).

    private val propertyGet by lazy {
        Class.forName("android.os.SystemProperties").getMethod("get", String::class.java)
    }

    @JvmStatic fun systemProperty(name: String): String = propertyGet.invoke(null, name) as String? ?: ""

    // ---- AChoreographer: a native frame callback is a FrameCallback on the renderer's own Choreographer.

    @JvmStatic fun onMainThread(): Boolean = Looper.myLooper() == Looper.getMainLooper()

    /** The display's frame period: the renderer's display, as the app's own Display reports it. */
    private fun frameIntervalNanos(): Long {
        val dm = app.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager
        val hz = dm.getDisplay(android.view.Display.DEFAULT_DISPLAY)?.refreshRate?.takeIf { it > 0f } ?: 60f
        return (1_000_000_000.0 / hz).toLong()
    }

    /** Posted on the main thread's Choreographer, whichever thread asks (Choreographer.getInstance is per looper). */
    @JvmStatic fun choreographerPost(entry: Long, delayMillis: Long) {
        val post = Runnable {
            Choreographer.getInstance().postFrameCallbackDelayed({ frameTimeNanos ->
                choreographerFrame(entry, frameTimeNanos, frameIntervalNanos())
            }, delayMillis)
        }
        if (onMainThread()) post.run() else main.post(post)
    }

    /** A refresh-rate callback just registered hears the current period, as Android's does. */
    @JvmStatic fun choreographerRate(entry: Long) { main.post { choreographerFrame(entry, 0, frameIntervalNanos()) } }

    /** ndk/choreographer.c: a frame (or a period) reaching the native callback it was posted for. */
    @JvmStatic external fun choreographerFrame(entry: Long, frameTimeNanos: Long, intervalNanos: Long)

    // ---- audio (ndk/audio.c, under OpenSL ES and AAudio): an AudioTrack of the app's own Android per stream.

    private val trackApis = java.util.Collections.synchronizedMap(WeakHashMap<AudioTrack, String>())

    /** Which native API a track plays for ("OpenSL ES", "AAudio"); null for a track the app's Java code made. */
    @JvmStatic fun audioApiOf(track: AudioTrack): String? = trackApis[track]

    /** What a native audio API asked for and was refused, for the audio witness (any thread → Device.observe). */
    val audioRefusals = java.util.concurrent.ConcurrentLinkedQueue<Pair<String, String>>()

    @JvmStatic fun audioRefused(api: String, what: String) { audioRefusals.add(api to what) }

    private fun channelMask(channels: Int): Int = when (channels) {
        1 -> AudioFormat.CHANNEL_OUT_MONO; 2 -> AudioFormat.CHANNEL_OUT_STEREO; 4 -> AudioFormat.CHANNEL_OUT_QUAD
        6 -> AudioFormat.CHANNEL_OUT_5POINT1; 8 -> AudioFormat.CHANNEL_OUT_7POINT1_SURROUND; else -> 0
    }

    /** A stream's track, as Android's native audio makes one: PCM, streaming, media. Null when Android refuses it. */
    @JvmStatic fun audioOpen(api: String, rate: Int, channels: Int, encoding: Int, lowLatency: Boolean): Any? = try {
        val format = AudioFormat.Builder().setSampleRate(rate).setEncoding(encoding).apply {
            channelMask(channels).let { if (it != 0) setChannelMask(it) else setChannelIndexMask((1 shl channels) - 1) }
        }.build()
        AudioTrack.Builder()
            .setAudioAttributes(AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC).build())
            .setAudioFormat(format)
            .setTransferMode(AudioTrack.MODE_STREAM)
            .setPerformanceMode(if (lowLatency) AudioTrack.PERFORMANCE_MODE_LOW_LATENCY else AudioTrack.PERFORMANCE_MODE_NONE)
            .build().also { trackApis[it] = api }
    } catch (e: Exception) {
        audioRefused(api, "the app's Android refused a $rate Hz, $channels-channel stream (encoding $encoding): ${e.message}")
        null
    }

    @JvmStatic fun audioWrite(track: Any, pcm: ByteBuffer) {
        (track as AudioTrack).write(pcm, pcm.remaining(), AudioTrack.WRITE_NON_BLOCKING)
    }
    @JvmStatic fun audioPlay(track: Any) = (track as AudioTrack).play()
    @JvmStatic fun audioPause(track: Any) = (track as AudioTrack).pause()
    @JvmStatic fun audioFlush(track: Any) = (track as AudioTrack).flush()
    @JvmStatic fun audioStop(track: Any) = (track as AudioTrack).stop()
    @JvmStatic fun audioRelease(track: Any) { trackApis.remove(track); (track as AudioTrack).release() }
    @Suppress("DEPRECATION")
    @JvmStatic fun audioVolume(track: Any, left: Float, right: Float) { (track as AudioTrack).setStereoVolume(left, right) }

    // ---- ANativeActivity: the Activity's own calls, on the main thread as NativeActivity makes them.

    @JvmStatic fun activity(activity: Activity, what: String, x: Int, y: Int) {
        main.post {
            when (what) {
                "finish" -> activity.finish()
                "windowFlags" -> activity.window.setFlags(x, x or y)
                "windowFormat" -> activity.window.setFormat(x)
                "showSoftInput" -> (activity.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager)
                    .showSoftInput(activity.window.decorView, x)
                "hideSoftInput" -> (activity.getSystemService(Context.INPUT_METHOD_SERVICE) as InputMethodManager)
                    .hideSoftInputFromWindow(activity.window.decorView.windowToken, x)
            }
        }
    }

    // ---- ASensorManager: a native event queue is a listener on the app's SensorManager.

    private val sensors: SensorManager get() = app.getSystemService(Context.SENSOR_SERVICE) as SensorManager

    @JvmStatic fun sensorTypes(): IntArray = sensors.getSensorList(Sensor.TYPE_ALL).map { it.type }.distinct().toIntArray()

    @JvmStatic fun sensorInfo(type: Int): Array<String>? = sensors.getDefaultSensor(type)?.let { s ->
        arrayOf(s.name ?: "", s.vendor ?: "", s.stringType ?: "", s.resolution.toString(), s.minDelay.toString(),
            s.maximumRange.toString(), s.reportingMode.toString(), s.fifoMaxEventCount.toString(),
            s.fifoReservedEventCount.toString(), if (s.isWakeUpSensor) "1" else "0")
    }

    @JvmStatic fun sensorQueue(queue: Long): Any = SensorQueue(queue)
    @JvmStatic fun sensorEnable(q: Any, type: Int, periodUs: Int) = (q as SensorQueue).enable(type, periodUs)
    @JvmStatic fun sensorDisable(q: Any, type: Int, unused: Int) = (q as SensorQueue).disable(type)
    @JvmStatic fun sensorRate(q: Any, type: Int, periodUs: Int) = (q as SensorQueue).rate(type, periodUs)
    @JvmStatic fun sensorClose(q: Any, unused: Int, unused2: Int) = (q as SensorQueue).close()

    /** Into the native queue's ring (ndk/sensor.c). */
    @JvmStatic external fun sensorEvent(queue: Long, type: Int, accuracy: Int, timestamp: Long, values: FloatArray)

    private class SensorQueue(val queue: Long) : SensorEventListener {
        private val enabled = HashMap<Int, Int>() // type → period (µs)

        @Synchronized fun enable(type: Int, periodUs: Int): Boolean {
            val sensor = sensors.getDefaultSensor(type) ?: return false
            if (type in enabled) sensors.unregisterListener(this, sensor)
            enabled[type] = periodUs
            return sensors.registerListener(this, sensor, periodUs)
        }

        @Synchronized fun disable(type: Int): Boolean {
            val sensor = sensors.getDefaultSensor(type) ?: return false
            enabled.remove(type)
            sensors.unregisterListener(this, sensor)
            return true
        }

        /** ASensorEventQueue_setEventRate: a new period for a sensor already enabled; nothing else changes. */
        @Synchronized fun rate(type: Int, periodUs: Int): Boolean = if (type in enabled) enable(type, periodUs) else sensors.getDefaultSensor(type) != null

        @Synchronized fun close(): Boolean { enabled.clear(); sensors.unregisterListener(this); return true }

        override fun onSensorChanged(event: SensorEvent) = sensorEvent(queue, event.sensor.type, event.accuracy, event.timestamp, event.values)
        override fun onAccuracyChanged(sensor: Sensor?, accuracy: Int) {}
    }
}
