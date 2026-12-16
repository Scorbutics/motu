package dev.motu.android

import android.app.Activity
import android.content.Context
import android.content.res.AssetManager
import android.hardware.Sensor
import android.hardware.SensorManager
import android.os.Looper
import android.util.Log
import android.view.KeyEvent
import android.view.MotionEvent
import android.view.Surface
import android.view.SurfaceHolder
import android.view.SurfaceView
import android.view.ViewGroup
import android.view.WindowManager
import android.widget.FrameLayout
import androidx.test.core.app.ApplicationProvider
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.IOException
import org.junit.Assert.assertEquals
import org.junit.Assert.assertTrue
import org.junit.Assume
import org.junit.Before
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.Robolectric
import org.robolectric.Shadows.shadowOf
import org.robolectric.annotation.Config
import org.robolectric.shadows.SensorEventBuilder
import org.robolectric.shadows.ShadowLog
import org.robolectric.shadows.ShadowSensor

/** native/probe/ndk_probe.c: an Android library calling motu's NDK layer the way an app's native code does. */
object NdkProbe {
    @JvmStatic external fun log(text: String): String
    @JvmStatic external fun asset(assets: AssetManager, name: String): String
    @JvmStatic external fun configuration(assets: AssetManager): String
    @JvmStatic external fun looper(): String
    @JvmStatic external fun sensorStart(): String
    @JvmStatic external fun sensorRead(): String
    @JvmStatic external fun motion(motion: MotionEvent, key: KeyEvent): String
    @JvmStatic external fun window(surface: Surface): String
    @JvmStatic external fun gl(surface: Surface): String
    @JvmStatic external fun env(name: String): String?
    @JvmStatic external fun finish(activity: Activity): String
}

/**
 * The NDK layer, held against the renderer's own Android: every answer the probe prints was fetched by the
 * native side, and is compared with what the framework says directly. Runs with -Pmotu.native=true, a
 * bionic_translation build (native/bionic.sh, or -Pmotu.bionic) and an Android NDK; skipped otherwise.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], shadows = [LayerSurfaceView::class, CanvasSurface::class, ProcessEnvLinux::class])
class NdkProbeTest {
    private val context: Context get() = ApplicationProvider.getApplicationContext()

    @Before fun load() {
        Assume.assumeTrue("needs -Pmotu.native=true, a bionic_translation build and an Android NDK",
            System.getProperty("motu.nativeLibs")?.contains("probe") == true && System.getProperty("java.library.path")?.contains("standins") == true)
        System.loadLibrary("motu_ndk_probe") // the JVM's own call, as the app's would be
    }

    @Test fun `the native log is the app's Java log`() {
        NdkProbe.log("from native code")
        assertTrue(ShadowLog.getLogsForTag("motu-probe").toString(),
            ShadowLog.getLogsForTag("motu-probe").any { it.msg == "from native code" && it.type == Log.WARN })
    }

    /** The first file the framework's assets hold (Robolectric serves Android's own). */
    private fun firstAsset(am: AssetManager, dir: String): String? {
        for (name in am.list(dir) ?: emptyArray()) {
            val path = if (dir.isEmpty()) name else "$dir/$name"
            try { am.open(path).use { if (it.available() > 8) return path } } catch (e: IOException) { firstAsset(am, path)?.let { return it } }
        }
        return null
    }

    @Test fun `assets are the app's AssetManager's`() {
        val am = context.assets
        val name = firstAsset(am, "") ?: return Assume.assumeTrue("no asset to read", false)
        val bytes = am.open(name).use { it.readBytes() }
        val head = bytes.take(4).joinToString("") { "%02x".format(it) }
        assertEquals("length=${bytes.size} read=4 head=$head remaining=${bytes.size - 4} afterSeek=2 fd=yes fdHead=$head sameManager=yes",
            NdkProbe.asset(am, name))
        assertEquals("missing sameManager=yes", NdkProbe.asset(am, "motu/no-such-asset"))
    }

    @Test fun `the configuration is the app's resources'`() {
        val c = context.resources.configuration
        assertEquals("density=${c.densityDpi} sdk=35 orientation=${c.orientation} widthDp=${c.screenWidthDp} heightDp=${c.screenHeightDp} " +
            "language=${c.locales[0].language} country=${c.locales[0].country}", NdkProbe.configuration(context.assets))
    }

    @Test fun `the looper polls, wakes and calls back as Android's`() {
        var result = ""
        // A thread of its own: a looper belongs to its thread, and this one must start without one.
        Thread { result = NdkProbe.looper() }.apply { start(); join(10_000) }
        assertEquals("before=0 same=1 added=1 ident=7 fdMatches=1 input=1 idle=-3 woken=-1 called=-2 callbacks=1 removedAlready=0", result)
    }

    @Test fun `a native sensor queue is a listener on the app's SensorManager`() {
        val sm = context.getSystemService(Context.SENSOR_SERVICE) as SensorManager
        val accelerometer = ShadowSensor.newInstance(Sensor.TYPE_ACCELEROMETER)
        shadowOf(sm).addSensor(accelerometer)
        val started = NdkProbe.sensorStart()
        assertTrue(started, started.contains("type=1") && started.contains("enabled=0") && started.contains("rate=0"))
        // What motu's sensor knob does: the app's listeners get the event — the native queue among them.
        shadowOf(sm).sendSensorEventToListeners(SensorEventBuilder.newBuilder().setSensor(accelerometer)
            .setValues(floatArrayOf(1f, 2f, 3f)).setTimestamp(123L).build())
        assertEquals("ident=3 events=1 type=1 x=1.0 y=2.0 z=3.0 timestamp=123 disabled=0", NdkProbe.sensorRead())
    }

    @Test fun `input events are the renderer's MotionEvent and KeyEvent`() {
        val motion = MotionEvent.obtain(1000L, 1000L, MotionEvent.ACTION_DOWN, 10f, 20f, 0)
        assertEquals("type=2 action=0 pointers=1 x=10.0 y=20.0 pressure=1.0 downTimeNs=1000000000 key=29 keyType=1 keyAction=0",
            NdkProbe.motion(motion, KeyEvent(KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_A)))
    }

    /** The compositor takes a posted buffer on its own thread. */
    private fun arrived(view: SurfaceView): Boolean {
        repeat(300) { if (SurfaceLayers.latch(view.rootView)) return true; Thread.sleep(10) }
        return false
    }

    @Test fun `a native window is its SurfaceView's Surface`() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        val view = SurfaceView(activity)
        val heard = mutableListOf<String>()
        view.holder.addCallback(object : SurfaceHolder.Callback {
            override fun surfaceCreated(h: SurfaceHolder) { heard += "created" }
            override fun surfaceChanged(h: SurfaceHolder, format: Int, w: Int, hh: Int) { heard += "changed ${w}x$hh" }
            override fun surfaceDestroyed(h: SurfaceHolder) { heard += "destroyed" }
        })
        activity.setContentView(FrameLayout(activity).apply { addView(view, ViewGroup.LayoutParams(100, 50)) })
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals(listOf("created", "changed 100x50"), heard)
        val surface = view.holder.surface
        assertTrue(surface.isValid)
        val r = NdkProbe.window(surface)
        println("motu ndk probe: window $r ${ShadowLog.getLogsForTag("motu-native").map { it.msg }}")
        assertTrue(r, r.startsWith("same=1 width=100 height=50 locked=0 stride=100 posted=0 "))
        assertTrue(r, r.endsWith(" geometry=0 resized=8x4 format=4"))
        // The posted buffer is the layer the compositor draws: red, as the native side filled it.
        assertTrue(arrived(view))
        assertEquals(android.graphics.Color.RED, SurfaceLayers.latest(view)!!.getPixel(50, 25))

        // The holder's own Canvas reaches the same queue.
        val canvas = view.holder.lockCanvas()!!
        canvas.drawColor(0xffff0000.toInt())
        view.holder.unlockCanvasAndPost(canvas)
        assertTrue(arrived(view))
        assertEquals(android.graphics.Color.RED, SurfaceLayers.latest(view)!!.getPixel(10, 10))

        // GL: the host's, on a pbuffer the window's size; a swap posts the frame into the same queue.
        val gl = NdkProbe.gl(surface)
        println("motu ndk probe: gl $gl")
        assertTrue(gl, gl.contains(" visual=1 window=1 size=100x50 swapped=1 "))
        assertTrue(arrived(view))
        assertEquals(android.graphics.Color.BLUE, SurfaceLayers.latest(view)!!.getPixel(50, 25))

        view.visibility = android.view.View.GONE
        shadowOf(Looper.getMainLooper()).idle()
        assertEquals("destroyed", heard.last())
        assertTrue(!surface.isValid)
    }

    @Test fun `Os setenv is the environment native code reads`() {
        android.system.Os.setenv("MOTU_PROBE_ENV", "42", true)
        assertEquals("42", android.system.Os.getenv("MOTU_PROBE_ENV"))
        assertEquals("42", NdkProbe.env("MOTU_PROBE_ENV"))
        android.system.Os.unsetenv("MOTU_PROBE_ENV")
        assertEquals(null, NdkProbe.env("MOTU_PROBE_ENV"))
    }

    @Test fun `a native activity's calls are its Activity's`() {
        val activity = Robolectric.buildActivity(Activity::class.java).setup().get()
        NdkProbe.finish(activity)
        shadowOf(Looper.getMainLooper()).idle()
        assertTrue(activity.isFinishing)
        assertTrue(activity.window.attributes.flags and WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON != 0)
    }
}
