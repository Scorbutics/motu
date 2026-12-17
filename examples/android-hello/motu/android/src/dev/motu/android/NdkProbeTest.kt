package dev.motu.android

import android.app.Activity
import android.content.Context
import android.content.res.AssetManager
import android.hardware.Sensor
import android.hardware.SensorManager
import android.hardware.display.DisplayManager
import android.os.Looper
import android.util.Log
import android.view.Choreographer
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
import java.time.Duration
import java.util.concurrent.CountDownLatch
import java.util.concurrent.TimeUnit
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
import org.robolectric.shadows.ShadowAudioTrack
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
    @JvmStatic external fun choreographerPost(): String
    @JvmStatic external fun choreographerPoll(): String
    @JvmStatic external fun choreographerMain(): String
    @JvmStatic external fun choreographerMainFrame(): Long
    @JvmStatic external fun bitmap(bitmap: android.graphics.Bitmap): String
    @JvmStatic external fun compress(): ByteArray?
    @JvmStatic external fun aaudioCallback(ms: Int): String
    @JvmStatic external fun aaudioWrite(frames: Int): String
    @JvmStatic external fun opensles(buffers: Int): String
    @JvmStatic external fun strerror(): String
    // native/probe/abi_probe.c
    @JvmStatic external fun signals(): String
    @JvmStatic external fun pthreads(): String
    @JvmStatic external fun posix(dir: String): String
    @JvmStatic external fun terminal(): String
    @JvmStatic external fun netdb(): String
    @JvmStatic external fun properties(): String
    @JvmStatic external fun libc(): String
}

/**
 * The NDK layer, held against the renderer's own Android: every answer the probe prints was fetched by the
 * native side, and is compared with what the framework says directly. Runs with -Pmotu.native=true, a
 * build of motu's loader (native/loader.sh, or -Pmotu.loader) and an Android NDK; skipped otherwise.
 */
@RunWith(AndroidJUnit4::class)
@Config(sdk = [35], shadows = [LayerSurfaceView::class, CanvasSurface::class, ProcessEnvLinux::class, TimedAudioTrack::class, MotuMediaPlayer::class, MotuSoundPool::class, MotuMediaCodec::class])
class NdkProbeTest {
    private val context: Context get() = ApplicationProvider.getApplicationContext()

    @Before fun load() {
        Assume.assumeTrue("needs -Pmotu.native=true, a build of motu's loader and an Android NDK",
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

    /** The frame the app's Java code draws next: what a native callback must be handed too. */
    private fun nextJavaFrame(): () -> Long {
        var t = 0L
        Choreographer.getInstance().postFrameCallback { t = it }
        return { t }
    }

    /** The frames the app's Java Choreographer draws from now on (each distinct frame time, the first 20). */
    private fun javaFrames(): Set<Long> {
        val frames = linkedSetOf<Long>()
        val each = object : Choreographer.FrameCallback {
            // Re-posted for the NEXT frame: Robolectric may draw it without the clock moving, so wait for one that does.
            override fun doFrame(t: Long) {
                frames += t
                if (frames.size < 20) Choreographer.getInstance().postFrameCallbackDelayed(this, 1)
            }
        }
        Choreographer.getInstance().postFrameCallback(each)
        return frames
    }

    private val period: Long get() {
        val hz = (context.getSystemService(Context.DISPLAY_SERVICE) as DisplayManager).getDisplay(android.view.Display.DEFAULT_DISPLAY).refreshRate
        return (1_000_000_000.0 / hz).toLong()
    }

    @Test fun `strerror_r is bionic's, an int with the message in the buffer`() {
        // ERANGE (34) when the buffer is short, as bionic says it, with as much as fits.
        assertEquals("0 Operation not permitted | 34 Ope", NdkProbe.strerror())
    }

    // bionic's ABI where glibc's differs (native/abi.c, abi_posix.c): every expected value is bionic's, and each
    // one comes out otherwise, or a canary after the app's object is overwritten, when glibc is called as is.

    @Test fun `signal sets are bionic's 8 bytes, and a handler's sa_mask is kept whole`() {
        assertEquals("filled=1 emptied=1 canary=1 reported=1 inHandler=1 blocked64=1 jumped=1 restored=1 jumpCanary=1", NdkProbe.signals())
    }

    @Test fun `pthread attributes and locks the shim maps answer through the glibc object`() {
        // inherit=0 is bionic's PTHREAD_EXPLICIT_SCHED; trywr=16 is EBUSY under the read lock; kind=1 is
        // bionic's PTHREAD_RWLOCK_PREFER_WRITER_NONRECURSIVE_NP.
        assertEquals("guard=8192 inherit=0 created=1 type=1 twice=1 timed=0 tryrd=0 trywr=16 sem=3 clock=1 kind=1", NdkProbe.pthreads())
    }

    @Test fun `regex, glob, fnmatch, libgen, stdio, pathconf and nl_langinfo take bionic's layouts and numbers`() {
        val dir = java.nio.file.Files.createTempDirectory("motu-abi").toFile()
        try {
            assertEquals("fnmatch=1,1 regex=0,0 nsub=2 m=4-10,4-7,8-10 newline=0 regexCanary=1 " +
                "glob=0,2,a.txt,b.txt nomatch=-3 nocheck=0,1 offs=null,null,c.log globCanary=1 " +
                "basename=lib dirname=/usr fpos=5,1 setbuf=1 name_max=255 langinfo=UTF-8,Sunday,Dec,%m/%d/%y,. mallinfo=1",
                NdkProbe.posix(dir.absolutePath))
        } finally { dir.deleteRecursively() }
    }

    @Test fun `termios is the kernel's struct, posix_spawn's objects are bionic's pointers`() {
        // speed=13 is B9600; the child's exit status comes back through the spawned shell.
        assertEquals("get=0 set=0 canary=1 speed=13 raw=1 spawn=0 exit=7 canary=1", NdkProbe.terminal())
    }

    @Test fun `name lookup takes bionic's AI_ and NI_ flags and answers with its EAI_ codes`() {
        // flags=12 is bionic's AI_NUMERICHOST|AI_NUMERICSERV; 8 is its EAI_NONAME, 3 its EAI_BADFLAGS.
        assertEquals("got=0 port=8080 flags=12 numericserv=8 numerichost=8 badflags=3 canon=127.0.0.1 " +
            "name=0,127.0.0.1:80 strerror=Name or service not known", NdkProbe.netdb())
    }

    @Test fun `native system properties are the ones the app's Java side reads`() {
        val sdk = android.os.Build.VERSION.SDK_INT
        assertEquals("sdk=$sdk api=$sdk ro.product.model=${android.os.Build.MODEL} missing=null", NdkProbe.properties())
    }

    @Test fun `bionic's libc where it differs from glibc's is answered in bionic's shape`() {
        // Static recursive and error-checking mutexes; a 16-byte sem_t that waits, times out and leaves its
        // neighbour alone; thread_local per thread; long double as binary128; "" as C.UTF-8; bionic's sysconf
        // numbers; &__sF[n] as the standard streams; dlsym on libm answered in bionic's shape; pthread_exit
        // running pushed cleanups; pthread_atfork, which glibc keeps out of its shared library.
        assertEquals("recursive=0,0,16,0 errorcheck=0,35 sem=0,-1:110,-1:11,canary=1 tls=8,107 quad=1 strtold=1 " +
            "locale=C.UTF-8,1.5 sysconf=4096,1,65 sF=1,2 dlsym=0.47943 cleanup=1 atfork=0", NdkProbe.libc())
    }

    @Test fun `a native frame callback is a frame of the app's Choreographer, on the thread that asked`() {
        // A native callback is handed a frame the app's Java code draws too: the same clock, the same frames.
        val java = javaFrames()
        val posted = CountDownLatch(1)
        val drawn = CountDownLatch(1)
        var started = ""
        var result = ""
        val thread = Thread {
            started = NdkProbe.choreographerPost()
            posted.countDown()
            drawn.await(10, TimeUnit.SECONDS)
            result = NdkProbe.choreographerPoll()
        }.apply { start() }
        assertTrue(posted.await(10, TimeUnit.SECONDS))
        assertEquals("none=1 instance=1 same=1", started)
        // The main thread draws its next frame; the native callbacks were posted on the same Choreographer.
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(100))
        drawn.countDown()
        thread.join(10_000)
        val frame = Regex("frame=(\\d+)").find(result)?.groupValues?.get(1)?.toLong()
        assertTrue("$result not among the Java frames $java", frame in java)
        assertEquals("frames=1 vsyncs=1 rates=1 frame=$frame sameFrame=1 timelines=1 vsyncId=1 presentAfter=$period period=$period", result)
    }

    @Test fun `the main thread's native frame callbacks run in its own frames`() {
        assertEquals("instance=1", NdkProbe.choreographerMain())
        val java = nextJavaFrame()
        shadowOf(Looper.getMainLooper()).idleFor(Duration.ofMillis(100))
        assertTrue(java() > 0)
        assertEquals(java(), NdkProbe.choreographerMainFrame())
    }

    @Test fun `a locked bitmap's pixels are the app's Bitmap's, in Android's byte order`() {
        val bitmap = android.graphics.Bitmap.createBitmap(2, 1, android.graphics.Bitmap.Config.ARGB_8888)
        bitmap.setPixel(0, 0, android.graphics.Color.rgb(0xaa, 0xbb, 0xcc))
        val generation = bitmap.generationId
        assertEquals("got=0 width=2 height=1 stride=${bitmap.rowBytes} format=1 flags=0 dataspace=${bitmap.colorSpace!!.dataSpace} " +
            "locked=0 same=1 px0=aabbccff unlocked=0 notLocked=-1", NdkProbe.bitmap(bitmap))
        assertEquals(android.graphics.Color.rgb(0x11, 0x22, 0x33), bitmap.getPixel(1, 0))
        assertTrue(bitmap.generationId != generation)
        // An opaque RGB_565 bitmap says so.
        val opaque = android.graphics.Bitmap.createBitmap(2, 1, android.graphics.Bitmap.Config.RGB_565)
        assertTrue(NdkProbe.bitmap(opaque).startsWith("got=0 width=2 height=1 stride=${opaque.rowBytes} format=4 flags=1 "))
    }

    @Test fun `a native compress is the Bitmap's own encoder`() {
        val png = NdkProbe.compress()!!
        val decoded = android.graphics.BitmapFactory.decodeByteArray(png, 0, png.size)!!
        assertEquals(2, decoded.width)
        assertEquals(android.graphics.Color.RED, decoded.getPixel(0, 0))
        // Half-transparent blue, premultiplied as given: 0x80 alpha, blue at full.
        assertEquals(0x80, android.graphics.Color.alpha(decoded.getPixel(1, 0)))
        assertEquals(0xff, android.graphics.Color.blue(decoded.getPixel(1, 0)))
    }

    /** What reached the app's AudioTracks while [block] ran: per track, its API, format, bytes and peak. */
    private class Track(val api: String, val format: android.media.AudioFormat) { var bytes = 0L; var peak = 0.0 }

    private fun <T> listening(block: () -> T): Pair<T, Map<android.media.AudioTrack, Track>> {
        val tracks = LinkedHashMap<android.media.AudioTrack, Track>()
        val listener = ShadowAudioTrack.OnAudioDataWrittenListener { track, data, format ->
            synchronized(tracks) {
                val t = tracks.getOrPut(track) { Track(Ndk.audioApiOf(track) ?: "AudioTrack", format) }
                t.bytes += data.size
                val b = java.nio.ByteBuffer.wrap(data).order(java.nio.ByteOrder.LITTLE_ENDIAN)
                when (format.encoding) {
                    android.media.AudioFormat.ENCODING_PCM_FLOAT -> while (b.remaining() >= 4) t.peak = maxOf(t.peak, Math.abs(b.float.toDouble()))
                    android.media.AudioFormat.ENCODING_PCM_16BIT -> while (b.remaining() >= 2) t.peak = maxOf(t.peak, Math.abs(b.short.toInt()) / 32768.0)
                }
            }
        }
        ShadowAudioTrack.addAudioDataListener(listener)
        try { return block() to synchronized(tracks) { LinkedHashMap(tracks) } } finally { ShadowAudioTrack.removeAudioDataListener(listener) }
    }

    private fun field(r: String, name: String): String = Regex("(?:^| )$name=(\\S+)").find(r)?.groupValues?.get(1) ?: error("no $name in $r")

    @Test fun `an AAudio callback stream plays on an AudioTrack of the app, at the hardware's pace`() {
        val (r, tracks) = listening { NdkProbe.aaudioCallback(300) }
        println("motu ndk probe: aaudio $r")
        assertTrue(r, r.startsWith("opened=0 rate=48000 format=2 burst=192 started=0 state=AAUDIO_STREAM_STATE_STARTED "))
        assertTrue(r, r.endsWith(" stopped=0 stoppedState=AAUDIO_STREAM_STATE_STOPPED write=AAUDIO_ERROR_INVALID_STATE"))
        // Asked for as the hardware plays: the elapsed time's worth of frames, plus the buffer's room at most.
        val frames = field(r, "callbackFrames").toLong()
        val expected = field(r, "elapsedMs").toLong() * 48
        assertTrue(r, frames in (expected * 7 / 10)..(expected * 13 / 10 + 2 * 192))
        assertTrue(r, field(r, "stamped") == "0" && field(r, "position").toLong() > 0)
        val track = tracks.values.single()
        assertEquals("AAudio", track.api)
        assertEquals(48000, track.format.sampleRate)
        assertEquals(2, track.format.channelCount)
        assertEquals(android.media.AudioFormat.ENCODING_PCM_FLOAT, track.format.encoding)
        assertEquals(frames * 8, track.bytes)
        assertTrue("peak ${track.peak}", track.peak in 0.45..0.5)
    }

    @Test fun `an AAudio write blocks for room as a device's does, and input is refused`() {
        Ndk.audioRefusals.clear()
        val (r, tracks) = listening { NdkProbe.aaudioWrite(9600) }
        println("motu ndk probe: aaudio write $r")
        assertTrue(r, r.startsWith("capacity=960 primed=960 rest=8640 "))
        assertTrue(r, r.endsWith(" written=9600 input=AAUDIO_ERROR_UNAVAILABLE"))
        // 200 ms of sound, 20 ms of it taken at once: the rest waits for the hardware to play.
        assertTrue(r, field(r, "tookMs").toLong() in 150L..450L)
        val track = tracks.values.single()
        assertEquals(9600L * 2, track.bytes)
        assertTrue("peak ${track.peak}", track.peak in 0.24..0.26)
        assertTrue(Ndk.audioRefusals.toString(), Ndk.audioRefusals.any { it.first == "AAudio" && "microphone" in it.second })
    }

    @Test fun `an OpenSL ES buffer queue plays on an AudioTrack of the app, under Android's rules`() {
        val (r, tracks) = listening { NdkProbe.opensles(25) }
        println("motu ndk probe: opensles $r")
        // One engine; nothing before Realize but the configuration, set then and only then; an interface not
        // requested is not handed out; decoding is refused.
        assertTrue(r, r.startsWith("made=0 twice=4 early=1 created=0 configured=0 reconfigured=1 unrequested=12 callbacks=25 index=25 "))
        assertTrue(r, r.endsWith(" decode=9"))
        // 25 buffers of 20 ms, handed back as the track takes them.
        assertTrue(r, field(r, "tookMs").toLong() in 350L..900L)
        val track = tracks.values.single()
        assertEquals("OpenSL ES", track.api)
        assertEquals(44100, track.format.sampleRate)
        assertEquals(android.media.AudioFormat.ENCODING_PCM_16BIT, track.format.encoding)
        assertEquals(25L * 882 * 4, track.bytes)
        assertTrue("peak ${track.peak}", track.peak in 0.49..0.51)
    }

    @Test fun `the audio witness says what the app plays, and when it stops`() {
        val events = mutableListOf<org.json.JSONObject>()
        val device = Device { events += it }
        device.install()
        Ndk.audioRefusals.clear()
        NdkProbe.aaudioCallback(200)
        device.observe(null)
        Thread.sleep(700)
        device.observe(null)
        val said = events.filter { it.optString("service") == "audio" }.map { it.getString("text") }
        assertEquals(2, said.size)
        assertEquals("The app plays audio through AAudio: 48000 Hz, stereo, float", said[0])
        assertTrue(said[1], Regex("The app stopped playing \\(AAudio\\): 0\\.\\d s, peak -6 dBFS").matches(said[1]))
    }

    @Test fun `a page that asked hears the app's tracks, 16-bit, in 20 ms messages`() {
        val got = java.util.Collections.synchronizedList(mutableListOf<ByteArray>())
        val page = object : Client {
            override val isOpen = true
            override fun send(text: String) {}
            override fun sendBinary(bytes: ByteArray) { got += bytes }
        }
        val device = Device { }
        device.install()
        LiveAudio.listen(page)
        val r = try { NdkProbe.aaudioCallback(300) } finally { LiveAudio.listen(null) }
        val frames = field(r, "callbackFrames").toLong()
        var heard = 0L
        var peak = 0
        got.forEachIndexed { i, m ->
            val b = java.nio.ByteBuffer.wrap(m)
            assertEquals("MOTA", String(m, 0, 4))
            val n = b.getInt(4)
            val meta = org.json.JSONObject(String(m, 8, n))
            assertEquals(48000, meta.getInt("rate"))
            assertEquals(2, meta.getInt("channels"))
            assertEquals(i, meta.getInt("seq"))
            val pcm = java.nio.ByteBuffer.wrap(m, 8 + n, m.size - 8 - n).order(java.nio.ByteOrder.LITTLE_ENDIAN)
            val chunk = (m.size - 8 - n) / 4
            assertTrue("a message of $chunk frames", chunk >= 960) // 20 ms of 48 kHz, no smaller
            heard += chunk
            while (pcm.remaining() >= 2) peak = maxOf(peak, Math.abs(pcm.short.toInt()))
        }
        // Everything the app played, but what was still gathering into a message when the page stopped listening.
        assertTrue("heard $heard of $frames", heard in (frames - 960)..frames)
        // The probe's float tone, 0.5 of full scale, as 16-bit.
        assertTrue("peak $peak", peak in 16000..16400)
        // Not listening: nothing more is sent.
        val before = got.size
        NdkProbe.aaudioCallback(100)
        assertEquals(before, got.size)
    }
}
