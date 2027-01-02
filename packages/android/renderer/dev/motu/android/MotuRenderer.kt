package dev.motu.android

import android.graphics.Bitmap
import android.os.Build
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.runtime.Composable
import androidx.compose.runtime.CompositionLocalProvider
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.SideEffect
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.layout.layout
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.LocalView
import androidx.compose.ui.platform.testTag
import androidx.compose.ui.layout.layoutId
import androidx.compose.ui.layout.Layout
import androidx.compose.ui.test.SemanticsMatcher
import androidx.compose.ui.test.captureToImage
import androidx.compose.ui.test.hasAnyAncestor
import androidx.compose.ui.test.hasClickAction
import androidx.compose.ui.test.hasTestTag
import androidx.compose.ui.test.hasText
import androidx.compose.ui.test.junit4.createComposeRule
import androidx.compose.ui.test.onNodeWithTag
import androidx.compose.ui.test.performClick
import androidx.test.ext.junit.runners.AndroidJUnit4
import java.io.ByteArrayOutputStream
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import org.json.JSONArray
import org.json.JSONObject
import org.junit.Assume
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.ConscryptMode
import org.robolectric.annotation.LooperMode

/**
 * The Android renderer: ONE warm Robolectric sandbox, ONE activity, content set ONCE and re-aimed by
 * swapping the slots it composes. It is a JUnit test only because that is how Robolectric boots; it
 * is skipped unless a transport is chosen (`-Pmotu.renderer=<port>`, or `-Dmotu.transport=`), so the
 * app's own test runs never block on it.
 *
 * Threading: the transport's thread only ENQUEUES. Everything Android happens on this test thread
 * (Robolectric's main looper), one request at a time, each answered by exactly one settled or error.
 *
 * Graphics come from `-Drobolectric.graphicsMode` (NATIVE for frames; LEGACY needs no native library
 * and yields semantics only — then set `-Dmotu.frames=false`). No TLS is ever needed, so Conscrypt,
 * which loads a native library, is off.
 */
@RunWith(AndroidJUnit4::class)
@ConscryptMode(ConscryptMode.Mode.OFF)
@LooperMode(LooperMode.Mode.PAUSED)
@Config(sdk = [35], qualifiers = "w360dp-h640dp-xhdpi", shadows = [ManifestProviders::class, KeyMap::class, WindowRenderer::class, LayerSurfaceView::class, CanvasSurface::class, NoMagnifier::class, ProcessEnvLinux::class, TimedAudioTrack::class, MotuMediaPlayer::class, MotuSoundPool::class, MotuMediaCodec::class])
class MotuRenderer {

    /** -Dmotu.trace=true: where a slow JVM (a browser one) is spending its time. */
    private val tracing = System.getProperty("motu.trace") == "true"
    private val traceStart = System.nanoTime()
    init { if (tracing) println("MOTU_TRACE +0ms instance created (sandbox up)") }

    private fun trace(what: String) {
        if (tracing) println("MOTU_TRACE +${(System.nanoTime() - traceStart) / 1_000_000}ms $what")
    }

    @get:Rule
    val rule = createComposeRule()

    /**
     * [root]: the screen (the app's root composable) this island is placed in, or null in the
     * one-frame-per-slot view; [place]: the root's parameter it fills; [screen]: the arrangement it is
     * in — the root as one PAGE shows it (see [screenOf]).
     */
    private class Slot(val target: String, val binding: Binding, var seed: JSONObject, val generation: Int,
                       val root: String? = null, val place: String? = null, val screen: String? = null) {
        /** The arrangement this slot lives in: its screen, or the one-frame-per-slot view. */
        val arrangement: String get() = screen ?: FRAMES
    }

    /**
     * A screen is one page's: two pages (two tabs on one region, two agents' checks) that place islands
     * in the same root composable each get their own copy of it, as two devices would — never one
     * arrangement whose places the second page finds already filled by the first.
     */
    private fun screenOf(root: String, conn: Client) = "$root@${System.identityHashCode(conn).toString(36)}"

    private class Request(val conn: Client, val msg: JSONObject) {
        val at = System.nanoTime()
        /** From its arrival to now, minus nothing: the time it queued plus the time it took. */
        fun waitedMs() = (System.nanoTime() - at) / 1_000_000
    }

    private val queue = LinkedBlockingQueue<Request>()

    /** slot name → what it renders; replaced immutably so Compose sees every change. */
    private var slots by mutableStateOf(sortedMapOf<String, Pair<Slot, Array<Any?>>>())
    private var generation = 0

    /**
     * The ARRANGEMENTS the slots live in, as a device holds Activities: each screen (a region's declared
     * arrangement — the app's own root composable, at the window's size, each island in its place) and
     * the one-frame-per-slot view all stay COMPOSED, keeping their state, while only the FRONT one is
     * laid out and drawn. A request naming a slot brings its arrangement to the front first, as an
     * Activity resumes; so what is captured, measured and drawn live is always what that slot's page
     * is looking at. [FRAMES] names the one-frame-per-slot view.
     */
    private var front by mutableStateOf<String?>(null)

    /** In the one-frame-per-slot view, the slot the last request named: the only one laid out and drawn. */
    private var frameFocus by mutableStateOf<String?>(null)
    private val rootBindings = HashMap<String, Binding>()

    /** The front arrangement when it is a screen: its root and binding. */
    private val screen: Pair<String, Binding>?
        get() = front?.takeIf { it != FRAMES }?.let { id ->
            slots.values.firstOrNull { it.first.screen == id }?.first?.root?.let { id to rootBindings.getValue(it) }
        }

    /** NRP `frames` with a bench animation: while it runs, the renderer shows [FrameBench] alone. */
    private var benchKind by mutableStateOf<String?>(null)

    /** The window's view (the compose host), for the live surface. */
    private var hostView: android.view.View? = null
    private var live: LiveSurface? = null

    /** A socket client's pushed live frames (NRP `stream`, see [LiveStream]); one client streams at a time. */
    private var stream: LiveStream? = null
        set(v) { if (field !== v) field?.close(); field = v } // its encoder goes with it

    /** Something other than a tick ran since the last live frame (a mount, a tap, a capture): draw the next one. */
    private var liveStale = true

    /**
     * Until this sandbox time (ms), live frames are drawn whether anything looks dirty or not. hwui's
     * host build does not report running render-thread animators (a ripple's fade) through
     * `SYNC_REDRAW_REQUESTED`, and they only advance when a frame is drawn: so for a second after
     * anything happens, every tick draws.
     */
    private var liveUntil = 0L

    /**
     * Whether what made the live frame stale could have started such an animator: anything but a state
     * being set (`mount`, `keys`, `unmount`) or the page's own setup (`hello`, `display`), which presses
     * nothing. Only then does the second above run:
     * after a state switch it drew some 30 frames of nothing moving before the page could read the islands.
     */
    private var livePressed = false
    private val STATE_ONLY = setOf("mount", "keys", "unmount", "hello", "display")

    /** Which connection mounted each slot, so a client that goes away takes its slots with it. */
    private val owners = HashMap<String, Client>()

    /** Frames need NATIVE graphics; a renderer without them answers with semantics alone. */
    private val frames = System.getProperty("motu.frames") != "false"

    /**
     * How a frame travels. `png` (the default): encoded, hashed and base64'd into the reply, for a
     * client on the other end of a socket. `raw` (only on a page transport): the bitmap's pixels go to
     * the page through [PageHost.frame], which draws them into a canvas and hashes them itself — no
     * encode, no decode. A request can ask for either with `"frame": "png" | "raw"`.
     */
    /** The page hosting this JVM, when the renderer runs in a browser ([Transport.page]); set in serve(). */
    private var page: PageHost? = null
    /** The buffer a picture is copied into for the page ([PageHost.framePremultiplied]), kept between pictures. */
    private var premultiplied: java.nio.ByteBuffer? = null
    /**
     * Pictures handed over since the last collection. A picture leaves no garbage on the Java heap (it is
     * copied into [premultiplied]), and the native memory an app's drawing holds (its Bitmaps) is freed only
     * when Java collects: Android asks for a collection as native allocations grow, a host JVM does not —
     * the garbage of the per-picture array that went before was what made it collect. Unchecked, that
     * memory peaked 145 MB higher in a View-drawn app's snapshot (and grows a page's memory). Past
     * [PICTURES_PER_GC] the renderer collects at its next idle moment; past twice that, between two requests
     * all the same (a client that never pauses: a crawl, a snapshot's warm-up). See [collectIfOwed].
     */
    private var pictured = 0
    private val PICTURES_PER_GC = 16
    private fun collectIfOwed(idle: Boolean) {
        if (pictured < (if (idle) PICTURES_PER_GC else 2 * PICTURES_PER_GC) || finger.held) return
        pictured = 0
        System.gc()
    }
    /** Reachable by anyone (a published lagoon's server): what only the person running it may ask is refused. */
    private val public = System.getProperty("motu.renderer.public") == "true"
    /** What the process that started it sends with `shutdown` (MOTU_RENDERER_TOKEN, set by a renderer hub). */
    private val token = System.getProperty("motu.renderer.token").orEmpty()
    private val defaultFrame = System.getProperty("motu.frameFormat") ?: "png"

    /** -Dmotu.countNatives=true (browser classpath only): which native-graphics calls each request made. */
    private val countNatives = System.getProperty("motu.countNatives") == "true"
    private val nativeCounter by lazy { Class.forName("org.robolectric.internal.bytecode.MotuNativeCount") }

    /**
     * -Dmotu.phases=true: each request's reply carries `phases`, the renderer's wall time per step (settle,
     * capture, encode …). On a page transport each step also calls [PageHost.mark], so the page can
     * split its own counters (native calls, upcalls into Java) by the same steps.
     */
    private val timingPhases by lazy { System.getProperty("motu.phases") == "true" } // lazy: a device sets it in serve()
    private val markPage get() = timingPhases && page != null
    private val phases = LinkedHashMap<String, Long>()

    private inline fun <T> phase(name: String, block: () -> T): T {
        if (!timingPhases) return block()
        if (markPage) page?.mark(name)
        val t = System.nanoTime()
        try {
            return block()
        } finally {
            phases[name] = (phases[name] ?: 0L) + (System.nanoTime() - t) / 1000
            if (markPage) page?.mark("")
        }
    }

    /** The reply, with the request's phases (in µs) when they are timed. */
    private fun withPhases(answer: JSONObject): JSONObject {
        if (timingPhases && phases.isNotEmpty()) {
            val o = JSONObject()
            for ((k, v) in phases) o.put(k, v)
            answer.put("phases", o)
        }
        phases.clear()
        return answer
    }

    /** Output events raised by island lambdas while handling the current request. */
    private val pendingEvents = ArrayList<Pair<String, Pair<String, List<Any?>>>>()

    /** Frames in a row with nothing moving before a stream rests (the page's live loop allowed 10 at 60 fps). */
    private val STREAM_REST = 10

    /** How soon a page that ticks this renderer comes back while an app thread works (see [appThreadsBusy]). */
    private val BUSY_LOOK_MS = 250L

    private fun isLiveInput(m: JSONObject): Boolean {
        val type = m.optString("type")
        return (type == "input" && m.optString("action") in setOf("down", "up", "pointer", "key", "text")) ||
            (type == "app" && m.optString("action") in setOf("pointer", "key", "text")) ||
            (type == "keys" && m.optBoolean("live", false))
    }

    /** Requests put off while another page's press is held, with when they arrived. */
    private val deferred = ArrayDeque<Pair<Request, Long>>()
    private val HELD_WAIT_NS = 1_500_000_000L

    /** The connection whose live input came last: the one a held press belongs to. */
    private var fingerOwner: Client? = null
    /** A live phone left this long without input may be taken by another page. */
    private val STREAM_IDLE_NS = 120_000_000_000L

    @Test
    fun serve() {
        // On a device there is no -D: `am instrument -e motu.renderer 8787 …` arrives as arguments.
        // (Under Robolectric the bundle is empty.)
        val args = androidx.test.platform.app.InstrumentationRegistry.getArguments()
        for (k in args.keySet()) if (k.startsWith("motu.")) System.setProperty(k, args.getString(k) ?: "")
        val transport = Transports.fromSystem()
        // Browser JVM only: the shadow map is final now, so framework calls with no shadow may be
        // linked as direct calls (MotuDirect, web/patches). Absent elsewhere.
        motuDirect?.getField("ready")?.setBoolean(null, true)
        Assume.assumeTrue("not a renderer run (-Pmotu.renderer=<port> or -Dmotu.transport=)", transport != null)
        page = transport!!.page
        val booted = System.nanoTime()
        trace("test body entered")
        // A spare (Spare): booted ahead of any page, it waits here for the hub to name its state.
        if (Spare.asked && page == null) {
            val port = System.getProperty("motu.renderer").orEmpty().toIntOrNull()
                ?: throw IllegalStateException("a spare renderer needs its port (motu.renderer)")
            when (val told = Spare.await(port, token)) {
                is Spare.Stop -> { println("MOTU_RENDERER_SPARE stopped before any state"); return }
                is Spare.Assigned -> System.setProperty("motu.snapshot", told.snapshot)
            }
        }
        // The starting state, before anything of the app is shown: the snapshot this renderer was started
        // from (AppData). One that is not there ends the start here, with the snapshots there are.
        // MOTU_RENDERER_STEP <step> [label]: where the start is, for a renderer hub to tell the page waiting
        // on it (PROCESS_BOOT in @motujs/native-islands), as MOTU_RENDERER_READY tells it the end.
        System.getProperty("motu.snapshot")?.ifBlank { null }?.let { println("MOTU_RENDERER_STEP snapshot Restoring snapshot \"$it\"") }
        AppData.placeDeclared(org.robolectric.RuntimeEnvironment.getApplication())
        AppData.restoreDeclared(org.robolectric.RuntimeEnvironment.getApplication())
        println("MOTU_RENDERER_STEP host")

        rule.mainClock.autoAdvance = false
        rule.setContent {
            val view = LocalView.current
            SideEffect { hostView = view }
            val shown = front
            val bench = benchKind
            // A bench animation is drawn OVER the content, never instead of it: the slots stay composed,
            // so the semantics ids a client already holds still name the same nodes afterwards.
            Box {
            FrontOnly(shown) {
                for ((arrangement, entries) in slots.entries.groupBy { it.value.first.arrangement }) {
                    key(arrangement) {
                        Box(Modifier.layoutId(arrangement)) {
                            if (arrangement == FRAMES) {
                                // One island at a time, alone at the window's top: the one the request is
                                // about ([frameFocus]). The others stay COMPOSED — their state kept, as the
                                // screens below the front one are — but are not laid out, so a tall island
                                // never pushes another off the window, and none is drawn over another.
                                Box {
                                    for ((name, entry) in entries) {
                                        val (slot, args) = entry
                                        key(name, slot.generation) {
                                            Box(Modifier.placedOnlyIf(name == frameFocus).testTag(tagOf(name))) {
                                                CompositionLocalProvider(LocalIslandTarget provides slot.binding.target) {
                                                    MotuProviders { slot.binding.Render(args) }
                                                }
                                            }
                                        }
                                    }
                                }
                            } else {
                                // The window, filled: what a device shows, with the app's own root arranging
                                // the islands. The root brings the app's theme, so a placed island gets no
                                // MotuProviders of its own.
                                val root = rootBindings.getValue(entries.first().value.first.root!!)
                                Box(Modifier.fillMaxSize().testTag(screenTag(arrangement))) {
                                    val placed = entries.associateBy { it.value.first.place }
                                    root.Render(root.rootArguments { param ->
                                        val entry = placed[param] ?: return@rootArguments NOTHING
                                        val name = entry.key
                                        val (slot, args) = entry.value
                                        val content: @Composable () -> Unit = {
                                            key(name, slot.generation) {
                                                Box(Modifier.testTag(tagOf(name))) { slot.binding.Render(args) }
                                            }
                                        }
                                        content
                                    })
                                }
                            }
                        }
                    }
                }
            }
            if (bench != null) FrameBench.Content(bench)
            }
        }
        trace("setContent returned")
        settle()
        trace("first settle done")
        Witnesses.start()
        transport!!.start(
            onMessage = { conn, message ->
                val msg = try { JSONObject(message) } catch (e: Exception) {
                    reply(conn, Nrp.error(-1, 1, "not JSON: ${e.message}")); null
                }
                if (msg != null) queue.put(Request(conn, msg))
            },
            onClose = { conn -> queue.put(Request(conn, JSONObject().put("type", "closed"))) },
            onReady = { where ->
                val ms = (System.nanoTime() - booted) / 1_000_000
                println("MOTU_RENDERER_READY $where sandbox=${ms}ms")
                // A page has no stdout to watch: tell it through the transport too.
                page?.booted(ms)
            },
        )

        // The app's lab, when motu started the renderer to drive one (MOTU_LAB): see [RendererLab].
        val lab = RendererLab.load(LabHost { app })

        while (true) {
            collectIfOwed(idle = false)
            // A lab request is handled here, between two NRP requests, on the app's thread.
            lab?.frame()
            // A streaming client gets its next frame whenever one is due, between requests or for want of any.
            asking = null
            stream?.let { rewake(it) }
            stream?.let { if (streamDue(it)) streamFrame(it) }
            // A request put off while another page held a press comes back once the press ends, or is
            // taken anyway after HELD_WAIT_NS (the press is then cancelled: see below).
            val due = deferred.firstOrNull()?.takeIf { !finger.held || System.nanoTime() - it.second > HELD_WAIT_NS }
            val req = if (due != null) deferred.removeFirst().first else {
                // A lab is framed once per turn: the loop turns at least every 16 ms while one is served.
                val wait = stream?.let { streamWaitMs(it) }.let { w -> if (lab == null) w ?: 200 else minOf(w ?: 16, 16) }
                val next = queue.poll(if (deferred.isEmpty()) wait else minOf(wait, 16), TimeUnit.MILLISECONDS)
                if (next == null) {
                    if (deferred.isEmpty()) collectIfOwed(idle = true) // nobody waiting: a collection owed goes now
                    continue
                }
                val t = next.msg.optString("type")
                // A request that would settle, while a press is held — another page's, or the pressing page's
                // own island re-read racing its finger: it waits for the release (a tap is a few ms), in
                // order with whatever that page sent before it. Live input is never held back.
                val settles = t !in setOf("tick", "ack", "closed", "shutdown") && !isLiveInput(next.msg)
                if (settles && (finger.held || deferred.any { it.first.conn === next.conn })) {
                    deferred.addLast(next to System.nanoTime())
                    continue
                }
                next
            }
            val type = req.msg.optString("type")
            val seq = req.msg.optInt("seq", -1)
            asking = req.conn
            val handledFrom = System.nanoTime()
            // The process that started it (a renderer hub) holds a token: its shutdown is honoured, public or not.
            val byStarter = type in setOf("shutdown", "snapshot") && token.isNotEmpty() && req.msg.optString("token") == token
            if (public && !byStarter && type in setOf("shutdown", "bench", "frames", "snapshot")) {
                reply(req.conn, Nrp.error(seq, 1, "$type is not offered by a public renderer"))
                continue
            }
            if (type == "shutdown") break
            if (type == "closed") {
                if (public) println("MOTU_REQ ${System.identityHashCode(req.conn).toString(36)} closed")
                // The client went away: its slots go with it, and nobody is left to answer. A press it held
                // is cancelled (a page closed mid-press never sends the up), or nothing would settle again.
                if (finger.held && fingerOwner === req.conn) { finger.drop(); liveStale = true; livePressed = true }
                owners.filterValues { it === req.conn }.keys.toList().forEach { owners.remove(it); removeSlot(it) }
                if (stream?.conn === req.conn) stream = null
                LiveAudio.closed(req.conn)
                // Settling for the pages that stay must never end the renderer: what cannot settle now (an
                // animation that outlives the wait) is said, and the next request settles again.
                if (!finger.held) try { settle() } catch (e: Contradicted) { println("motu renderer: after a page left: ${e.message}") }
                continue
            }
            if (type == "lab") {
                // A page's lab request (its lab panel): handed to the app's lab, answered once the lab has
                // handled it, in its frame at the top of this loop. No lab: said why.
                val conn = req.conn
                if (lab == null) { reply(conn, Nrp.error(seq, 1, RendererLab.absent)); continue }
                lab.request((req.msg.optJSONObject("request") ?: JSONObject()).toString()) { answer ->
                    reply(conn, JSONObject().put("type", "lab").put("seq", seq).put("answer", JSONObject(answer)))
                }
                continue
            }
            if (type == "ack") {
                // A pushed frame arrived: room for the next. No answer.
                stream?.takeIf { it.conn === req.conn }?.ack(req.msg.optInt("frame"))
                continue
            }
            // What a request changes is shown to the streaming page only when it is that page's: another
            // page's screen is not on the stream (it is brought back in front for each frame).
            if (type != "tick" && (stream == null || stream?.conn === req.conn)) {
                liveStale = true
                if (type !in STATE_ONLY) livePressed = true
            }
            // A request that waits for idle must not meet a running View animation (see finishAnimations);
            // a held press is the one state where one runs on purpose, and only live input comes then.
            val liveInput = isLiveInput(req.msg)
            // Live input wakes the stream for a full rest period, so it ends with the "still" notice the page
            // re-reads its islands on — even when the input moved nothing that animates.
            if (liveInput) fingerOwner = req.conn
            if (type != "tick" && !liveInput && type != "closed" && finger.held) {
                // A settled request cannot meet a held press: it would wait for an idle that never comes
                // (a held press animates). The press is cancelled first, as Android cancels a gesture
                // when its window changes; the page that held it sees the frame without it.
                finger.drop()
                liveStale = true
                livePressed = true
            }
            if (liveInput) stream?.takeIf { it.conn === req.conn }?.let { it.still = 0; it.quiet = 0; it.lastInputNs = System.nanoTime() }
            if (type != "tick" && !liveInput && type != "closed") {
                try { finishAnimations() } catch (e: Contradicted) {
                    reply(req.conn, Nrp.error(req.msg.optInt("seq", -1), 2, e.message ?: "an animation never ends")); continue
                }
            }
            Liveness.working(listOf(type, req.msg.optString("action"), req.msg.optString("phase")).filter { it.isNotEmpty() }.joinToString(" "))
            // A live tick is the stream's, not a state a page asks for: never recorded.
            if (recorder.isRecording && type != "tick" && !liveInput) { recording = req.conn; recorded.clear() }
            val answer = try {
                handle(type, req)
            } catch (e: Contradicted) {
                Nrp.error(seq, 1, e.message ?: "contradicted")
            } catch (e: Throwable) {
                // A composition that threw may have left its slot broken: drop it so the sandbox stays usable.
                req.msg.optString("slot").takeIf { it.isNotEmpty() }?.let { removeSlot(it) }
                Nrp.error(seq, 1, "${e.javaClass.simpleName}: ${e.message}")
            }
            asking = null
            for ((slot, ev) in pendingEvents) emit(slot, ev, req.conn, seq)
            pendingEvents.clear()
            Liveness.idle()
            // What the app did meanwhile, beyond its frame (logs, files, databases, network): see [Witnesses].
            if (type != "tick" && !liveInput && answer.optString("type") == "settled") Witnesses.since()?.let { answer.put("witness", it) }
            reply(req.conn, withPhases(answer))
            if (recording != null) {
                recorder.record(System.identityHashCode(req.conn), req.msg, recorded)
                recording = null
            }
            if (public) {
                // A public renderer's operator sees who asks what (no values): one line a request.
                val what = listOf(req.msg.optString("action"), req.msg.optString("phase"), if (req.msg.optBoolean("live")) "live" else "").filter { it.isNotEmpty() }.joinToString("/")
                println("MOTU_REQ ${System.currentTimeMillis() % 1_000_000} took=${(System.nanoTime() - handledFrom) / 1_000_000}ms waited=${req.waitedMs()}ms ${System.identityHashCode(req.conn).toString(36)} $type${if (what.isEmpty()) "" else " $what"} -> ${answer.optString("type")}${answer.optString("message").takeIf { it.isNotEmpty() }?.let { " ($it)" } ?: ""}")
            }
            if (countNatives) println(nativeCounter.getMethod("dump", String::class.java).invoke(null, type).also {
                nativeCounter.getMethod("reset").invoke(null)
            })
        }
        transport.stop()
    }

    private fun handle(type: String, req: Request): JSONObject {
        val m = req.msg
        val seq = m.optInt("seq", -1)
        val name = m.optString("slot")
        // The page that sent this is looking at the slot's arrangement: bring it to the front.
        slots[name]?.first?.let { bringToFront(it.arrangement); if (it.arrangement == FRAMES) focusFrame(name) }
        if (type == "app" || (type == "display" && m.optBoolean("app", false))) appInFront = true
        return when (type) {
            "hello" -> {
                // Which app this renderer runs, so a page never draws another app's screens as its own.
                val app = org.robolectric.RuntimeEnvironment.getApplication().packageName
                val expect = m.optString("expect")
                if (expect.isNotEmpty() && expect != app) throw Contradicted("this renderer runs $app, not $expect")
                Nrp.ready(seq, robolectricVersion(), Build.VERSION.SDK_INT, app, AppData.restored)
            }
            "snapshot" -> {
                // The app's data as it is now, kept as a starting state another renderer can begin from.
                // With the app's Activities, when it runs: the screen it is on comes back with it.
                val activities = if (appMode.isInitialized()) app.savedActivities() else null
                val saved = AppData.save(org.robolectric.RuntimeEnvironment.getApplication(), m.optString("name"), activities)
                JSONObject().put("type", "settled").put("seq", seq).put("snapshot", saved)
            }
            "fingerprint" -> {
                // What the app's data is now, without its bytes (AppData.fingerprint): what a recipe reached,
                // compared with what its snapshot holds.
                val context = org.robolectric.RuntimeEnvironment.getApplication()
                val names = if (appMode.isInitialized()) app.activityNames() else emptyList()
                JSONObject().put("type", "settled").put("seq", seq).put("fingerprint", AppData.fingerprint(context, activities = names))
            }
            "mount" -> {
                if (name.isEmpty()) throw Contradicted("mount needs a slot")
                val target = m.getString("target")
                val binding = Binding.resolve(target)
                val (root, place) = placeFor(name, m.optJSONObject("screen"), req.conn)
                val screenId = root?.let { screenOf(it, req.conn) }
                put(name, Slot(target, binding, m.optJSONObject("seed") ?: JSONObject(), ++generation, root, place, screenId))
                front = screenId ?: FRAMES
                if (screenId == null) frameFocus = name
                owners[name] = req.conn
                settled(seq, name, started = System.nanoTime(), frame = m.optString("frame", defaultFrame))
            }
            "keys" -> {
                val current = slots[name]?.first ?: throw Contradicted("keys for slot '$name', which is not mounted")
                val values = m.optJSONObject("values") ?: JSONObject()
                val merged = JSONObject(current.seed.toString())
                values.keys().forEach { merged.put(it, values.get(it)) }
                // Same generation: a key update recomposes, it does not remount (remembered state survives) —
                // unless it changes WHICH parameters take their default. Compose assumes a call site always
                // passes the same arguments: a parameter left to its default records no value, so when it is
                // later given, the change goes unseen (a summary seeded {} then handed the group stayed empty).
                // An app's own call cannot do that; a seed can, so that call starts afresh.
                val p = current.binding.params
                fun defaulted(seed: JSONObject) = p.filter { it.hasDefault && it.lambdaArity == null && (!seed.has(it.name) || seed.isNull(it.name)) }.map { it.name }
                val gen = if (defaulted(current.seed) != defaulted(merged)) ++generation else current.generation
                put(name, Slot(current.target, current.binding, merged, gen, current.root, current.place, current.screen))
                // `live`: no settled frame — the next ticks show the recomposition, alongside whatever is
                // animating (a released ripple fading). A settled frame would end those animations first.
                if (m.optBoolean("live", false)) {
                    return JSONObject().put("type", "settled").put("seq", seq).put("slot", name).put("live", true)
                }
                settled(seq, name, started = System.nanoTime(), frame = m.optString("frame", defaultFrame))
            }
            "input" -> {
                if (slots[name] == null) throw Contradicted("input for slot '$name', which is not mounted")
                val started = System.nanoTime()
                when (val action = m.optString("action")) {
                    "tap" -> phase("tap") { tap(name, m) }
                    "down", "up" -> {
                        // Live input: no settled frame (that would wait for idle while a held press animates
                        // forever); the next ticks show it. Events it raised still precede this reply.
                        press(name, m, down = action == "down")
                        return JSONObject().put("type", "settled").put("seq", seq).put("slot", name).put("live", true).put("action", action)
                    }
                    "key", "text" -> {
                        // The page's keyboard on the window the device shows (see Keyboard): live.
                        val view = windowRoot() ?: throw Contradicted("nothing is composed yet")
                        keyboard.catchUp()
                        if (action == "key") keyboard.key(view, m) else keyboard.text(view, m)
                        return JSONObject().put("type", "settled").put("seq", seq).put("slot", name).put("live", true).put("action", action)
                    }
                    "pointer" -> {
                        // A finger on the screen the page shows, at x,y (window px): live, like down/up.
                        val view = windowRoot() ?: throw Contradicted("nothing is composed yet")
                        val phase = finger.apply(view, m)
                        softenRipples()
                        return JSONObject().put("type", "settled").put("seq", seq).put("slot", name).put("live", true)
                            .put("action", action).put("phase", phase)
                    }
                    else -> throw Contradicted("input action '$action' is not supported yet")
                }
                settled(seq, name, started, frame = m.optString("frame", defaultFrame))
            }
            "frames" -> frames(seq, m)
            "live" -> {
                // The live view's content: a bench animation that never stops, or (null) the screen again.
                benchKind = m.optString("bench").ifEmpty { null }?.also {
                    if (it !in setOf("draw", "recompose", "idle", "pinch", "timer", "text")) throw Contradicted("live bench '$it': one of draw, recompose, idle, pinch, timer, text")
                }
                settle()
                JSONObject().put("type", "settled").put("seq", seq).put("slot", "live").put("bench", benchKind ?: JSONObject.NULL)
            }
            "tick" -> tick(seq, m)
            "stream" -> {
                // Live frames pushed to this client, or no longer. Not on the page transport: there the page ticks.
                if (page != null) throw Contradicted("stream needs a socket client; a page ticks")
                val held = stream?.takeIf { it.conn !== req.conn && it.conn.isOpen }
                if (m.optBoolean("on", true) && held != null && System.nanoTime() - held.lastInputNs < STREAM_IDLE_NS) {
                    // One live phone per renderer: another page holds it, and is using it.
                    return Nrp.error(seq, 2, "busy: another page is using the live phone on this renderer")
                }
                if (m.optBoolean("on", true)) {
                    // Left idle, it is taken over; its page is told, and goes back to settled frames.
                    if (held != null) reply(held.conn, JSONObject().put("type", "stream").put("state", "ended").put("reason", "taken"))
                    // VP9 when the page decodes it (it says so) and this machine has the encoder; else PNG rectangles.
                    val asks = m.optJSONArray("codecs")?.let { a -> (0 until a.length()).map { a.optString(it) } }.orEmpty()
                    val codec = "vp9".takeIf { it in asks && Vp9Encoder.available }
                    if (public) println("MOTU_STREAM ${System.identityHashCode(req.conn).toString(36)} on: page vp9=${m.optString("vp9", "?")} asks=$asks encoder=${Vp9Encoder.available} -> ${codec ?: "png"}")
                    stream = LiveStream(req.conn, m.optInt("window", 4).coerceIn(1, 16), m.optInt("maxFps", 60), codec)
                    liveStale = true
                } else if (stream?.conn === req.conn) stream = null
                JSONObject().put("type", "settled").put("seq", seq).put("slot", "live").put("stream", stream?.conn === req.conn)
                    .put("codec", stream?.takeIf { it.conn === req.conn }?.codec ?: "png")
            }
            "audio" -> {
                // The app's sound sent to this page, or no longer (see LiveAudio). Binary: a socket client only.
                if (page != null) throw Contradicted("audio needs a socket client")
                if (m.optBoolean("on", true)) LiveAudio.listen(req.conn) else if (LiveAudio.listening(req.conn)) LiveAudio.listen(null)
                JSONObject().put("type", "settled").put("seq", seq).put("slot", "live").put("audio", LiveAudio.listening(req.conn))
            }
            "display" -> {
                // Rotate or resize the device (see Display): a configuration change, settled.
                val shown = display.change(m, hostView)
                settle()
                // To a page driving the app (`app: true`) the reply is the app's — its stack, what happened
                // (each Activity recreated or not), the top's nodes — with the display in it.
                (if (m.optBoolean("app", false) && app.window != null) app.handle(seq, JSONObject().put("action", "state")) else
                    JSONObject().put("type", "settled").put("seq", seq).put("slot", name)).put("display", shown)
            }
            "app" -> app.handle(seq, m).also { liveStale = true }.let { r ->
                // `picture`: the window as the live view draws it, in the reply — for a page that shows the
                // app as a screen and is not live (a settled frame, as an island's), or wants one now.
                if (!m.optBoolean("picture", false) || r.optString("type") != "settled" || app.window == null) r
                else {
                    val t = tick(seq, JSONObject().put("dtMs", 0).put("news", false))
                    for (k in listOf("frame", "width", "height", "png", "pngSha256", "pixelsSha256", "live")) if (t.has(k)) r.put(k, t.get(k))
                    r
                }
            }
            "bench" -> JSONObject().put("type", "settled").put("seq", seq)
                .put("bench", Bench.run(m.optLong("budgetMs", 200), m.optString("only").ifEmpty { null }))
                .put("direct", motuDirect?.getMethod("summary")?.invoke(null) ?: "n/a")
            "unmount" -> {
                removeSlot(name)
                settle()
                JSONObject().put("type", "settled").put("seq", seq).put("slot", name).put("unmounted", true)
            }
            else -> throw Contradicted("unknown message type '$type'")
        }
    }

    /**
     * A client may go away with a request in flight (a page closed, a check's browser torn down). Its
     * answer is dropped; the renderer, and every other client's slots, carry on.
     */
    private fun reply(conn: Client, msg: JSONObject) {
        if (conn === recording) recorded += msg
        if (conn.isOpen) conn.send(msg.toString())
    }

    /** -Dmotu.record (MOTU_RECORD): where each answered request is appended; see [Recorder]. */
    private val recorder = Recorder(System.getProperty("motu.record"))
    /** The client whose request is being answered while recording, and what it was sent for it. */
    private var recording: Client? = null
    private val recorded = ArrayList<JSONObject>()

    private fun put(name: String, slot: Slot) {
        val args = slot.binding.arguments(slot.seed, name) { output, detail -> pendingEvents += name to (output to detail) }
        slots = sortedMapOf<String, Pair<Slot, Array<Any?>>>().apply { putAll(slots); put(name, slot to args) }
    }

    /**
     * [arrangement] to the front, laid out at once when it was not: a pointer goes to what the window
     * has LAID OUT, and a front changed only in state is shown at the next frame — a page's tap,
     * right after another page's request, landed on that page's island.
     */
    private var frontMoved = false
    /** The connection whose request is being handled (null between requests, in a pushed frame). */
    private var asking: Client? = null

    private fun bringToFront(arrangement: String) {
        if (front == arrangement && !appInFront) return
        front = arrangement
        appInFront = false
        frontMoved = true
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
    }

    /** [name] becomes the one island the per-slot view lays out — at once, so a tap lands on IT, not the last one shown. */
    private fun focusFrame(name: String) {
        if (frameFocus == name) return
        frameFocus = name
        frontMoved = true
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
    }

    /** An island's event goes to the page that owns the island (which is not always the one that asked). */
    private fun emit(slot: String, ev: Pair<String, List<Any?>>, asker: Client, seq: Int) {
        val owner = owners[slot] ?: asker
        reply(owner, Nrp.event(if (owner === asker) seq else -1, slot, ev.first, ev.second))
    }

    private fun removeSlot(name: String) {
        if (name in slots) slots = sortedMapOf<String, Pair<Slot, Array<Any?>>>().apply { putAll(slots); remove(name) }
        // The front arrangement emptied: the one below it (any that still has slots) comes back.
        val shown = front
        if (slots.values.none { it.first.arrangement == shown }) front = slots.values.lastOrNull()?.first?.arrangement
    }

    /**
     * Where a mounting slot goes, as (root, place): `screen: {root, param}` places it in the app's root
     * composable (the region's declared arrangement); no `screen` puts it in the one-frame-per-slot view.
     * Arrangements do not exclude each other — the device holds them all and shows the front one — but
     * within one screen a place holds one island.
     */
    private fun placeFor(name: String, spec: JSONObject?, conn: Client): Pair<String?, String?> {
        if (spec == null) return null to null
        val root = spec.getString("root")
        val param = spec.getString("param")
        val binding = rootBindings.getOrPut(root) { Binding.resolveRoot(root) }
        if (param !in binding.places) {
            throw Contradicted("$root has no place '$param' (its places: ${binding.places.joinToString().ifEmpty { "none" }})")
        }
        val screenId = screenOf(root, conn)
        slots.filterKeys { it != name }.values.map { it.first }.firstOrNull { it.screen == screenId && it.place == param }?.let {
            throw Contradicted("the place '$param' of $root is already filled by ${it.target}")
        }
        return root to param
    }

    /**
     * Every `RippleDrawable` in the window animates in SOFTWARE (`mForceSoftware`). On the hardware
     * canvas a ripple's animations run on the render thread (`RenderNodeAnimator`s on canvas
     * properties), and under Robolectric's native runtime those never finish: the session stays in
     * `mRunningAnimations` and the button keeps a ripple's tint forever, after the press was released
     * and in every later frame. In software the same animations are `ValueAnimator`s on the main
     * looper, which the sandbox's clock drives: they play in a live view and end, deterministically.
     *
     * It must happen before a ripple's first draw, where its animation session starts: so after an
     * input (a press creates the ripple) and before every frame. Not a shadow: on the browser JVM the
     * framework is linked offline against the shadows it knew, and a shadow added later is bypassed.
     */
    private fun softenRipples() {
        val root = windowRoot() ?: return
        fun soften(d: android.graphics.drawable.Drawable?) {
            if (d == null || !softened.add(d)) return
            when (d) {
                is android.graphics.drawable.RippleDrawable -> rippleForceSoftware.setBoolean(d, true)
                // The same for an animated vector (a CheckBox's tick, an AnimatedStateListDrawable's
                // transitions): on the render thread it stops part-way, and a checked box showed half a tick.
                is android.graphics.drawable.AnimatedVectorDrawable -> runCatching { avdOnUi?.invoke(d) }
                else -> {}
            }
            // What a drawable is made of: a state list's states and transitions, a layer's layers, a wrapper's.
            when (d) {
                is android.graphics.drawable.LayerDrawable -> for (i in 0 until d.numberOfLayers) soften(d.getDrawable(i))
                is android.graphics.drawable.DrawableWrapper -> soften(d.drawable)
                is android.graphics.drawable.DrawableContainer ->
                    (d.constantState as? android.graphics.drawable.DrawableContainer.DrawableContainerState)?.children?.forEach(::soften)
                else -> {}
            }
        }
        fun walk(v: android.view.View) {
            soften(v.background)
            soften(v.foreground)
            if (v is android.widget.CompoundButton) soften(v.buttonDrawable)
            if (v is android.widget.ImageView) soften(v.drawable)
            if (v is android.widget.AbsListView) soften(v.selector) // a list's pressed row: drawn by the list, no view's background
            if (v is android.view.ViewGroup) for (i in 0 until v.childCount) walk(v.getChildAt(i))
        }
        walk(root)
    }

    private val avdOnUi by lazy {
        runCatching { android.graphics.drawable.AnimatedVectorDrawable::class.java.getDeclaredMethod("forceAnimationOnUI").apply { isAccessible = true } }.getOrNull()
    }

    private val softened = java.util.Collections.newSetFromMap(java.util.WeakHashMap<android.graphics.drawable.Drawable, Boolean>())
    private val rippleForceSoftware by lazy {
        android.graphics.drawable.RippleDrawable::class.java.getDeclaredField("mForceSoftware").apply { isAccessible = true }
    }

    /**
     * `down` presses a node and holds it; `up` lifts the finger. In between the node is pressed for as
     * long as the client waits, live ticks drawing it: a ripple grows and stays, as under a finger.
     *
     * Real pointer input: a `MotionEvent` to the window at the node's centre (or `x`,`y` in window px),
     * not Compose's test injection, which waits for idle first, and a held press never is idle (its
     * ripple's noise loops forever). The centre is found at `down`, before anything is held; `up` lands
     * where `down` did.
     */
    private fun press(name: String, m: JSONObject, down: Boolean) {
        val view = windowRoot() ?: throw Contradicted("nothing is composed yet")
        if (down) {
            if (finger.held) throw Contradicted("down in '$name': a press is already held (send up first)")
            val at = if (m.has("x") && m.has("y")) m.getDouble("x").toFloat() to m.getDouble("y").toFloat() else viewAt(name, m, "down") ?: run {
                val b = target(name, m, "down").fetchSemanticsNode().boundsInWindow
                (b.left + b.right) / 2 to (b.top + b.bottom) / 2
            }
            finger.apply(view, JSONObject().put("phase", "down").put("x", at.first.toDouble()).put("y", at.second.toDouble()))
        } else {
            if (!finger.held) throw Contradicted("up in '$name': no press is held")
            finger.apply(view, JSONObject().put("phase", "up")) // where down landed
        }
        softenRipples()
    }

    /** The one finger on the screen: a node press (down/up) and the page's pointer events (see [Finger]). */
    private val finger = Finger()

    /** The page's keyboard on the window the device shows (see [Keyboard]). */
    private val keyboard = Keyboard(frame = {
        Snapshot.sendApplyNotifications()
        rule.mainClock.advanceTimeByFrame()
        org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idle()
    })

    /** The app's own Activities, when a client launched it (NRP `app`): see [AppMode]. */
    private val display by lazy { Display { app } }
    private val appMode = lazy { AppMode(settle = ::settle, afterInput = ::softenRipples, finger = finger, keyboard = keyboard) }
    private val app by appMode

    /** The window the device shows: the app's top Activity while the app runs, else the renderer's own. */
    /**
     * The window live input and ticks go to: the running app's, while the app is what the pages last
     * asked about, else the window the regions' screens are composed in. A page driving the app and a
     * page showing a region can share one renderer; the app running must not take the region's finger.
     */
    /** The app is the screen (not islands alone): the phone's bars are on the display while it is. */
    private var appInFront = false
        set(v) { field = v; SystemBars.show(v) }
    private fun windowRoot(): android.view.View? = (if (appInFront) app.window else null) ?: hostView?.rootView

    /**
     * Where a node of a View island sits in the window (its centre, px), or null when [name] is not a View
     * island: those nodes are Views, which Compose's semantics never see.
     */
    private fun viewAt(name: String, m: JSONObject, what: String): Pair<Float, Float>? {
        val hosted = ViewIsland.hosted[name] ?: return null
        val v = when {
            m.has("node") -> ViewSemantics.viewOf(hosted, m.getInt("node"))
            m.has("text") -> ViewSemantics.clickableByText(hosted, m.getString("text"))
            else -> throw Contradicted("$what needs 'node' or 'text'")
        } ?: throw Contradicted("$what in '$name': no clickable node ${if (m.has("node")) "#" + m.get("node") else "\"" + m.optString("text") + "\""} on screen")
        return ViewSemantics.centreInWindow(v)
    }

    private fun target(name: String, m: JSONObject, what: String): androidx.compose.ui.test.SemanticsNodeInteraction {
        val inSlot = hasAnyAncestor(hasTestTag(tagOf(name)))
        return when {
            m.has("node") -> {
                val id = m.getInt("node")
                rule.onNode(SemanticsMatcher("semantics id $id") { it.id == id } and inSlot)
            }
            m.has("text") -> rule.onNode(hasText(m.getString("text")) and hasClickAction() and inSlot)
            else -> throw Contradicted("$what needs 'node' or 'text'")
        }
    }

    private fun tap(name: String, m: JSONObject) {
        // A View island: its nodes are Views, found by ViewSemantics, and tapped by a finger like a person's.
        viewAt(name, m, "tap")?.let { at ->
            val view = hostView?.rootView ?: throw Contradicted("nothing is composed yet")
            finger.drop()
            finger.apply(view, JSONObject().put("phase", "down").put("x", at.first.toDouble()).put("y", at.second.toDouble()))
            finger.apply(view, JSONObject().put("phase", "up").put("x", at.first.toDouble()).put("y", at.second.toDouble()))
            softenRipples()
            return
        }
        val inSlot = hasAnyAncestor(hasTestTag(tagOf(name)))
        val node = when {
            m.has("node") -> {
                val id = m.getInt("node")
                rule.onNode(SemanticsMatcher("semantics id $id") { it.id == id } and inSlot)
            }
            m.has("text") -> rule.onNode(hasText(m.getString("text")) and hasClickAction() and inSlot)
            else -> throw Contradicted("tap needs 'node' or 'text'")
        }
        try {
            node.performClick()
            softenRipples()
        } catch (e: AssertionError) {
            throw Contradicted("tap in '$name': ${e.message?.lineSequence()?.firstOrNull()}")
        }
    }

    /**
     * Run every View animation (`ValueAnimator`s: a ripple in software, a View fading) to its end on the
     * sandbox's clock, the Choreographer paused, a frame (16 ms) at a time, before anything waits for
     * idle. Left to Robolectric, an unpaused Choreographer advances the clock by itself frame after frame
     * and Espresso's idle never comes while one runs — after a press the renderer hung. Ending them here
     * makes a settled frame the state after the animations, deterministically. One that has not ended
     * after [maxMs] never will (a spinner): the request cannot settle, and says so (code 2), rather than hang.
     */
    private fun finishAnimations(maxMs: Long = 2000) {
        if (finger.held) return // a held finger animates for as long as it is held
        fun running() = (animationCallbacks.get(animationHandler.invoke(null)) as java.util.List<*>).count { it != null }
        if (running() == 0) return
        // What is SHOWN at rest is the settled state. A tap that opens an Activity leaves the tapped
        // button's ripple in the covered window: it begins its exit only in its next draw, which never
        // comes, so on a phone its 7 s noise runs out unseen. Here it was waited on as if on screen — and
        // left running, it keeps the sandbox from ever idling — so it ends now, where nobody sees it.
        val ended = (animationCallbacks.get(animationHandler.invoke(null)) as java.util.List<*>).filterNotNull()
            .filter(::unseen).onEach { (it as android.animation.Animator).end() }
        // Ending one redraws its window, and a redraw waits for a frame (a sync barrier holds the looper
        // until it comes): at least one frame passes, or Compose's waitForIdle would wait behind it forever.
        if (running() == 0 && ended.isEmpty()) return
        val looper = org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper())
        org.robolectric.shadows.ShadowChoreographer.setPaused(true)
        try {
            var waited = 0L
            var frame = 0
            while (running() > 0 || frame == 0) {
                if (waited >= maxMs) {
                    val which = (animationCallbacks.get(animationHandler.invoke(null)) as java.util.List<*>).filterNotNull()
                        .joinToString { a -> (a as? android.animation.ValueAnimator)?.let { v ->
                            val updates = runCatching {
                                (android.animation.ValueAnimator::class.java.getDeclaredField("mUpdateListeners").apply { isAccessible = true }.get(v) as? List<*>)
                                    ?.joinToString { it?.javaClass?.name ?: "null" }
                            }.getOrNull()
                            "${v.javaClass.name}(${v.duration} ms, repeat ${v.repeatCount}, started ${v.isStarted}, running ${v.isRunning}, " +
                                "fraction ${v.animatedFraction}, view ${ownerView(v)?.let { o -> "${o.javaClass.simpleName} in ${if (o.rootView === windowRoot()?.rootView) "the shown window" else "a covered window"}" }}, listeners [${v.listeners?.joinToString { it.javaClass.name }}], updates [$updates])"
                        } ?: a.javaClass.name }
                    throw Contradicted("${running()} View animation(s) still running after ${maxMs} ms of sandbox time: an endless animation (a spinner?) leaves no settled state to show [$which]")
                }
                // Some animations START when drawn (a released ripple begins its exit in its next draw):
                // a frame now and then, on the live surface, so they can.
                if (frame++ % 8 == 0) drawLive(force = true)
                looper.idleFor(java.time.Duration.ofMillis(16))
                waited += 16
            }
        } finally {
            org.robolectric.shadows.ShadowChoreographer.setPaused(false)
            deliverPendingFrame()
        }
    }

    private val frameScheduled by lazy {
        android.view.Choreographer::class.java.getDeclaredField("mFrameScheduled").apply { isAccessible = true }
    }

    /**
     * A frame asked for while the Choreographer was paused waits for the CLOCK to reach its vsync, and
     * unpausing does not deliver it. Meanwhile the window that asked holds the main looper behind a sync
     * barrier, so Compose's waitForIdle — whose own task queues behind it — waits forever. This moves the
     * clock to that frame (at most one frame's time), as a phone's next vsync would.
     */
    private fun deliverPendingFrame() {
        if (frameScheduled.get(android.view.Choreographer.getInstance()) != true) return
        val wait = org.robolectric.shadows.ShadowChoreographer.getNextVsyncTimeNanos() -
            android.os.SystemClock.uptimeMillis() * 1_000_000
        if (wait > 0) org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idleFor(java.time.Duration.ofNanos(wait))
    }

    /** The View an animator animates, found through what its listeners hold (a View, or a Drawable drawn by one). */
    private fun ownerView(animator: Any): android.view.View? {
        val v = animator as? android.animation.ValueAnimator ?: return null
        val roots = mutableListOf<Any>()
        runCatching {
            (android.animation.ValueAnimator::class.java.getDeclaredField("mUpdateListeners").apply { isAccessible = true }.get(v) as? List<*>)
                ?.filterNotNullTo(roots)
        }
        v.listeners?.filterNotNullTo(roots)
        val seen = java.util.Collections.newSetFromMap(java.util.IdentityHashMap<Any, Boolean>())
        var level: List<Any> = roots
        repeat(4) {
            val next = mutableListOf<Any>()
            for (o in level) {
                if (!seen.add(o)) continue
                if (o is android.view.View) return o
                if (o is android.graphics.drawable.Drawable) {
                    var cb: Any? = o.callback
                    while (cb is android.graphics.drawable.Drawable) cb = cb.callback
                    if (cb is android.view.View) return cb
                }
                var c: Class<*>? = o.javaClass
                while (c != null && !c.name.startsWith("java.")) {
                    for (f in c.declaredFields) {
                        if (java.lang.reflect.Modifier.isStatic(f.modifiers) || f.type.isPrimitive) continue
                        runCatching { f.isAccessible = true; f.get(o) }.getOrNull()?.let(next::add)
                    }
                    c = c.superclass
                }
            }
            level = next
        }
        return null
    }

    private fun unseen(animator: Any): Boolean {
        val view = ownerView(animator) ?: return false
        if (!view.isAttachedToWindow || view.windowVisibility != android.view.View.VISIBLE || !view.isShown) return true
        // The sandbox keeps a covered Activity's window "visible": what is shown is the window drawn live.
        val shown = windowRoot() ?: return false
        return view.rootView !== shown.rootView
    }

    /**
     * Compose's animations to their end, as [finishAnimations] does for the View system's: a settled
     * frame is the state the app comes to rest in, not the first frame of its way there. A radio chosen
     * by a key change animates its dot; captured at once, the frame showed the radio before — and the
     * readable nodes, already the new state, contradicted the picture. A Compose animation waits for its
     * next frame on the test clock (`hasAwaiters`); an app's timer (a `delay`) is not one.
     */
    private fun finishComposeAnimations(maxMs: Long = 5000) {
        if (finger.held || benchKind != null) return // a held press, a bench: animating on purpose
        var waited = 0L
        while (composeFrameAwaited()) {
            if (waited >= maxMs) throw Contradicted("a Compose animation still running after $maxMs ms of sandbox time: an endless animation (a spinner?) leaves no settled state to show")
            rule.mainClock.advanceTimeByFrame()
            rule.waitForIdle()
            waited += FRAME_MS
        }
    }

    /** Something composed waits for Compose's next frame, to change with it (see [ComposeRest]). */
    private fun composeFrameAwaited(): Boolean = frameClock?.let(ComposeRest::moving) ?: false

    /** The rule's TestMonotonicFrameClock (AndroidComposeTestRule.environment.frameClock), the clock every composed animation waits on. */
    private val frameClock: Any? by lazy {
        runCatching {
            val env = rule.javaClass.getDeclaredField("environment").apply { isAccessible = true }.get(rule)
            generateSequence<Class<*>>(env.javaClass) { it.superclass }.firstNotNullOf { c -> c.declaredFields.firstOrNull { it.name == "frameClock" } }
                .apply { isAccessible = true }.get(env)
        }.onFailure { println("motu: Compose's frame clock not found (${it.message}): settled frames do not wait for Compose animations") }.getOrNull()
    }

    /** One frame on the live surface (its pixels stay there for the next tick). */
    private fun drawLive(force: Boolean) {
        val view = windowRoot() ?: return
        if (view.width <= 0 || view.height <= 0) return // a window just opened, not laid out yet: nothing to draw
        softenRipples()
        LiveSurface.of(view, live, page).also { live = it }.draw(force)
        // Drawn outside a tick: the page has not seen it. For another page's request while one streams, the
        // next frame is only redrawn — it does not count as that screen moving (it would never rest).
        if (stream == null || asking == null || asking === stream?.conn) liveStale = true else frontMoved = true
    }

    private val animationHandler by lazy {
        Class.forName("android.animation.AnimationHandler").getDeclaredMethod("getInstance").apply { isAccessible = true }
    }
    private val animationCallbacks by lazy {
        Class.forName("android.animation.AnimationHandler").getDeclaredField("mAnimationCallbacks").apply { isAccessible = true }
    }

    /** Drain the looper and Compose, one frame at a time, until nothing is pending. Time never runs on its own. */
    private fun settle() {
        SystemBars.sync()
        finishAnimations()
        // A state write reaches Compose only once its snapshot is applied; THEN a frame can compose it.
        Snapshot.sendApplyNotifications()
        deliverPendingFrame()
        rule.waitForIdle()
        trace("  settle: idle")
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
        finishComposeAnimations()
        keyboard.framed()
        trace("  settle: frame")
    }

    private fun settled(seq: Int, name: String, started: Long, frame: String = defaultFrame): JSONObject {
        phase("settle") { settle() }
        softenRipples()
        val node = rule.onNodeWithTag(tagOf(name))
        val semantics = phase("semantics") {
            ViewIsland.hosted[name]?.let { ViewSemantics.describe(it) } ?: Semantics.describe(node.fetchSemanticsNode())
        }
        val out = JSONObject().put("type", "settled").put("seq", seq).put("slot", name)
            .put("semantics", semantics).put("density", rule.density.density.toDouble())
        // In a screen the frame is the WHOLE screen, and `at` says where this slot sits in it (device px).
        val placedIn = slots[name]?.first
        val root = placedIn?.root?.let { it to rootBindings.getValue(it) }
        val captured = if (root != null) rule.onNodeWithTag(screenTag(placedIn.arrangement)) else node
        if (root != null) {
            val origin = captured.fetchSemanticsNode().boundsInWindow
            val b = node.fetchSemanticsNode().boundsInWindow
            out.put("screen", root.first).put("at", JSONArray().put(b.left - origin.left).put(b.top - origin.top).put(b.width).put(b.height))
            // EVERY placed slot: a slot that mounts or changes size re-lays the root, and moves the others.
            val places = JSONObject()
            for ((other, entry) in slots) {
                if (entry.first.screen != placedIn.screen) continue
                val ob = rule.onNodeWithTag(tagOf(other)).fetchSemanticsNode().boundsInWindow
                places.put(other, JSONArray().put(ob.left - origin.left).put(ob.top - origin.top).put(ob.width).put(ob.height))
            }
            out.put("places", places)
        }
        if (!frames) return out.put("ms", (System.nanoTime() - started) / 1_000_000)
        // The page's live stream already shows these pixels: readable nodes and places only.
        if (frame == "none") return out.put("frame", "none").put("ms", (System.nanoTime() - started) / 1_000_000)
        // An island that draws nothing (an empty list) has no size, and a capture of nothing throws: its
        // frame is one transparent pixel — the state is real, it just shows nothing.
        val bitmap = phase("capture") {
            val size = captured.fetchSemanticsNode().size
            if (size.width <= 0 || size.height <= 0) Bitmap.createBitmap(1, 1, Bitmap.Config.ARGB_8888)
            else captured.captureToImage().asAndroidBitmap()
        }
        return withFrame(out, seq, name, bitmap, frame, started)
    }

    /** The frame into the reply: raw pixels through the page, or a PNG in the JSON. */
    private fun withFrame(out: JSONObject, seq: Int, name: String, bitmap: Bitmap, frame: String, started: Long): JSONObject {
        if (frame == "raw") {
            val page = page ?: throw Contradicted("frame 'raw' needs the page transport; ask for 'png'")
            val w = bitmap.width
            val h = bitmap.height
            // As the bitmap holds it, when the page takes that: one copy (copyPixelsToBuffer), where
            // getPixels converts every pixel to unpremultiplied BGRA between two copies of the array (about
            // 95 ms of a 230 ms update in a browser JVM). The page unpremultiplies.
            if (bitmap.config == Bitmap.Config.ARGB_8888 && bitmap.rowBytes == w * 4) {
                val buffer = phase("pixels") {
                    val need = w * h * 4
                    val b = premultiplied?.takeIf { it.capacity() >= need } ?: java.nio.ByteBuffer.allocateDirect(need).also { premultiplied = it }
                    b.clear(); b.limit(need)
                    pictured++
                    bitmap.copyPixelsToBuffer(b)
                    b.flip()
                    b
                }
                if (phase("handoff") { page.framePremultiplied(seq, name, w, h, buffer) }) {
                    return out.put("frame", "raw").put("width", w).put("height", h)
                        .put("ms", (System.nanoTime() - started) / 1_000_000)
                }
            }
            // Unpremultiplied 0xAARRGGBB, one native call; the page swizzles it into a canvas.
            val pixels = phase("pixels") { IntArray(w * h).also { bitmap.getPixels(it, 0, w, 0, 0, w, h) } }
            phase("handoff") { page.frame(seq, name, w, h, pixels) }
            return out.put("frame", "raw").put("width", w).put("height", h)
                .put("ms", (System.nanoTime() - started) / 1_000_000)
        }
        val png = phase("png") { ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray() }
        val sha = phase("sha") { MessageDigest.getInstance("SHA-256").digest(png).joinToString("") { "%02x".format(it) } }
        val b64 = phase("base64") { Base64.getEncoder().encodeToString(png) }
        return out.put("png", b64).put("pngSha256", sha)
            .put("width", bitmap.width).put("height", bitmap.height)
            .put("ms", (System.nanoTime() - started) / 1_000_000)
    }

    private fun tagOf(slot: String) = "motu-slot:$slot"
    private fun screenTag(root: String) = "$SCREEN_TAG:$root"

    /** Composes every child, lays out and draws only the one whose `layoutId` is [front]. */
    @Composable
    private fun FrontOnly(front: String?, content: @Composable () -> Unit) {
        Layout(content) { measurables, constraints ->
            val shown = measurables.firstOrNull { it.layoutId == front }?.measure(constraints)
            layout(shown?.width ?: 0, shown?.height ?: 0) { shown?.place(0, 0) }
        }
    }


    /**
     * NRP `tick {dtMs}`: one LIVE frame. The clock moves by `dtMs` (the page's real elapsed time,
     * capped at 100), then the window is drawn on the [LiveSurface]; the page gets its pixels and
     * `animating` (did this frame ask for another), and stops ticking when nothing moves.
     * Over a socket the frame comes back as a PNG, for checking; the live view is the page's.
     */
    /**
     * In how many ms (sandbox time) the app has its next task due, or null when nothing is scheduled:
     * the nearer of the main looper's next message (a `Handler.postDelayed`, a framework timeout) and the
     * next task on Compose's clock (a `delay` in an effect). The live page stops ticking once nothing
     * moves; with this it comes back when the app has something to do, so a timer the app runs is seen
     * without a touch.
     */
    private fun wakeInMs(): Long? {
        val now = android.os.SystemClock.uptimeMillis()
        val looper = runCatching {
            org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).nextScheduledTaskTime.toMillis()
        }.getOrNull()?.takeIf { it > 0 }?.let { it - now }
        val compose = runCatching {
            val clock = rule.mainClock // AbstractMainTestClock: internal to Kotlin, public to the JVM
            val scheduler = clock.javaClass.getMethod("getScheduler").invoke(clock) as kotlinx.coroutines.test.TestCoroutineScheduler
            val heap = schedulerEvents.get(scheduler)
            val next = heap.javaClass.getMethod("peek").apply { isAccessible = true }.invoke(heap) ?: return@runCatching null
            next.javaClass.getField("time").getLong(next) - scheduler.currentTime
        }.getOrNull()
        return listOfNotNull(looper, compose).map { maxOf(0, it) }.minOrNull()
    }

    /**
     * Whether an APP thread may still hand the main thread something to show: one that runs, waits for a
     * monitor, is about to start, or sleeps or waits with a timeout (a fake network delay, a retry, a pool
     * worker keeping itself alive). A thread waiting without a timeout only moves when another thread
     * moves it, and those are counted. Not counted: this thread, the renderer's own (`motu-*`), the JVM's,
     * outside the `main` group, and the platform's RenderThread — every app has it, it draws only what this
     * thread hands it, and it waits in native code, which reads as RUNNABLE. Unknown (no `main` group):
     * busy, so nothing is cut short.
     */
    private fun appThreadsBusy(): Boolean {
        var g: ThreadGroup? = Thread.currentThread().threadGroup
        while (g != null && g.name != "main") g = g.parent
        val main = g ?: return true
        val all = arrayOfNulls<Thread>(main.activeCount() + 16)
        val n = main.enumerate(all, true)
        if (n == all.size) return true // more than it could list
        val me = Thread.currentThread()
        for (i in 0 until n) {
            val t = all[i] ?: continue
            if (t === me || t.name.startsWith("motu-") || t.name == "RenderThread") continue
            if (t.state != Thread.State.WAITING && t.state != Thread.State.TERMINATED) return true
        }
        return false
    }

    private val schedulerEvents by lazy {
        kotlinx.coroutines.test.TestCoroutineScheduler::class.java.getDeclaredField("events").apply { isAccessible = true }
    }

    /** Whether [s] wants a frame now: room in its window, and something moving, stale, held or due. */
    private fun streamWants(s: LiveStream, now: Long = System.nanoTime()): Boolean {
        if (!s.conn.isOpen) { stream = null; return false }
        if (windowRoot() == null) return false
        val wants = liveStale || s.still < STREAM_REST || finger.held || (s.wakeAtNs?.let { now >= it } ?: false)
        // A frame wanted and held back by the link: the next frame's delivery rate measures the LINK.
        if (wants && !s.hasRoom) { s.capLimited = true; return false }
        return wants
    }

    private fun streamDue(s: LiveStream): Boolean {
        val now = System.nanoTime()
        return streamWants(s, now) && now - s.lastTickNs >= s.frameNs
    }

    /**
     * A still stream wakes for what the app has due: work scheduled when it went still, and what was
     * posted SINCE, from another thread — a database read, a download, a validation handing its result to
     * the main thread, as on a phone, where that result shows without a touch. Checked each time round
     * the loop (at most [streamWaitMs] apart).
     */
    private fun rewake(s: LiveStream) {
        if (s.still < STREAM_REST) return
        val inMs = wakeInMs() ?: return
        val at = System.nanoTime() + inMs * 1_000_000
        if (s.wakeAtNs.let { it == null || at < it }) s.wakeAtNs = at
    }

    /** How long the loop may wait for a request before [s]'s next frame is due. */
    private fun streamWaitMs(s: LiveStream): Long {
        val now = System.nanoTime()
        if (streamWants(s, now)) return maxOf(1L, (s.frameNs - (now - s.lastTickNs)) / 1_000_000)
        return s.wakeAtNs?.let { ((it - now) / 1_000_000).coerceIn(1L, 200L) } ?: 200L
    }

    /** One pushed frame: the clock moves by the wall time since the last one, as a page's tick does. */
    private fun streamFrame(s: LiveStream) {
        // The streaming page sees its own screen, whatever another page's request brought forward.
        slots.entries.firstOrNull { owners[it.key] === s.conn }?.value?.first?.let { bringToFront(it.arrangement) }
        val now = System.nanoTime()
        val waking = s.still >= STREAM_REST && s.wakeAtNs?.let { now >= it } == true
        val dt = if (s.lastTickNs == 0L) 16L else (now - s.lastTickNs) / 1_000_000
        s.lastTickNs = now
        s.ticks++
        val (out, surface, sync) = try {
            // The app's navigation in the last tick (a click its time delivered) is followed first.
            if (appInFront) app.followIfPending(moving = live?.animating ?: false)
            liveFrame(-1, JSONObject().put("dtMs", dt).put("wake", waking))
        } catch (e: Throwable) {
            println("motu: a streamed frame failed (${e.javaClass.simpleName}: ${e.message}); the stream stops")
            stream = null
            return
        } finally {
            phases.clear() // a streamed frame's phases are no request's
        }
        val tickMs = (System.nanoTime() - now) / 1e6
        for ((slot, ev) in pendingEvents) emit(slot, ev, s.conn, -1)
        pendingEvents.clear()
        // What the app did with the phone in this frame (a dialog the system now shows, a vibration, a
        // notification): told as it happens, the way the page is told after a tap.
        if (appInFront) app.news(moving = finger.held || out.optBoolean("animating"))?.let { reply(s.conn, JSONObject().put("type", "stream").put("state", "app").put("app", it)) }
        val animating = out.optBoolean("animating")
        val wasMoving = s.still < STREAM_REST
        s.still = if (animating) 0 else s.still + 1
        // Two IDLE frames in a row (see liveFrame) end the rest period: nothing can come for the rest of it.
        s.quiet = if (out.optBoolean("idle")) s.quiet + 1 else 0
        if (s.quiet >= 2 && s.still < STREAM_REST) s.still = STREAM_REST
        s.wakeAtNs = out.optLong("wakeInMs", -1).takeIf { it >= 0 }?.let { now + it * 1_000_000 }
        if (s.lastSurface !== surface) { s.reset(); s.lastSurface = surface }
        if (sync != -1 || s.sent == 0) {
            val meta = JSONObject().put("animating", animating).put("keyboard", out.opt("keyboard"))
                .put("rttMs", s.rttMs ?: JSONObject.NULL).put("inFlightCap", s.inFlightCap).put("tickMs", Math.round(tickMs * 10) / 10.0).put("frameMs", out.opt("frameMs")).put("drawMs", out.opt("drawMs"))
            out.optLong("wakeInMs", -1).takeIf { it >= 0 }?.let { meta.put("wakeInMs", it) }
            s.encode(surface.pixels, surface.width, surface.height, meta)?.let {
                s.conn.sendBinary(it)
                if (public && (s.sent <= 3 || s.sent % 30 == 0)) println("MOTU_STREAM ${System.currentTimeMillis() % 1_000_000} ${System.identityHashCode(s.conn).toString(36)} ${s.codec ?: "png"} sent=${s.sent} acked=${s.acked} cap=${s.inFlightCap} rtt=${s.rttMs} rate=${s.rateKBps}KB/s queued=${s.inFlightBytes} bytes=${it.size}")
            }
        }
        // The screen came to rest: said once, so the page reads its islands again (what is on screen).
        // Only when a frame went out since it was last said: the page's re-read wakes the stream, and a
        // notice for a screen that did not change would ask for another re-read, every rest, for ever.
        if (wasMoving && s.still >= STREAM_REST && s.sent != s.sentAtStill) {
            s.sentAtStill = s.sent
            reply(s.conn, JSONObject().put("type", "stream").put("state", "still").put("keyboard", out.opt("keyboard")))
            if (public) println("MOTU_STREAM ${System.identityHashCode(s.conn).toString(36)} still sent=${s.sent} acked=${s.acked}")
        }
    }

    private fun tick(seq: Int, m: JSONObject): JSONObject {
        val started = System.nanoTime()
        if (appInFront) app.followIfPending(moving = live?.animating ?: false)
        val (out, surface, sync) = liveFrame(seq, m)
        if (appInFront && seq >= 0 && m.optBoolean("news", true)) app.news(moving = finger.held || out.optBoolean("animating"))?.let { out.put("app", it) }
        if (sync == -1) return out.put("frame", "none").put("ms", (System.nanoTime() - started) / 1_000_000) // the page keeps what it shows
        if (surface.onCanvas) return out.put("frame", "gl").put("ms", (System.nanoTime() - started) / 1_000_000) // drawn on the page's canvas
        val page = page
        if (page != null) {
            val bytes = surface.bytes
            if (bytes != null) page.frameBytes(seq, surface.width, surface.height, bytes)
            else page.frameRgba(seq, surface.width, surface.height, surface.pixels)
            return out.put("frame", "rgba").put("ms", (System.nanoTime() - started) / 1_000_000)
        }
        // A socket client: the same pixels as a PNG (unpremultiplying is moot on the opaque window).
        val bitmap = Bitmap.createBitmap(surface.width, surface.height, Bitmap.Config.ARGB_8888)
        bitmap.copyPixelsFromBuffer(java.nio.IntBuffer.wrap(surface.pixels).let { ib ->
            java.nio.ByteBuffer.allocate(ib.capacity() * 4).order(java.nio.ByteOrder.LITTLE_ENDIAN).also { it.asIntBuffer().put(ib) }
        })
        return withFrame(out, seq, "live", bitmap, "png", started)
    }

    /** One live frame, drawn: the reply's fields, the surface holding its pixels, and the sync result (-1: skipped). */
    private fun liveFrame(seq: Int, m: JSONObject): Triple<JSONObject, LiveSurface, Int> {
        val view = windowRoot() ?: throw Contradicted("nothing is composed yet")
        // A frame advances at most 100 ms (a throttled tab must not jump an animation to its end). A WAKE
        // — the page coming back for a task the app scheduled (see [wakeInMs]) — advances the idle time.
        val dt = m.optLong("dtMs", 16).coerceIn(0, if (m.optBoolean("wake", false)) 60_000 else 100)
        val t0 = System.nanoTime()
        phase("frame") {
            Snapshot.sendApplyNotifications()
            if (dt > 0) {
                // Robolectric's Choreographer, unpaused, advances the clock BY ITSELF for every frame asked
                // for: a 400 ms ValueAnimator (a ripple in software, any View animation) ran to its end inside
                // one 33 ms tick. Paused, a frame waits for the clock, which the tick moves by dt. Only during
                // a tick: Compose's waitForIdle waits for a Choreographer frame, and would wait forever.
                org.robolectric.shadows.ShadowChoreographer.setPaused(true)
                rule.mainClock.advanceTimeBy(dt)
                // Compose's test clock moves Compose's frames, not the main looper: without this, what the
                // framework posts with a delay (RippleHostView releasing a ripple) never runs, and
                // SystemClock stands still.
                try {
                    org.robolectric.Shadows.shadowOf(android.os.Looper.getMainLooper()).idleFor(java.time.Duration.ofMillis(dt))
                } finally {
                    org.robolectric.shadows.ShadowChoreographer.setPaused(false)
                }
                keyboard.framed()
            }
            if (m.optBoolean("idle", false)) rule.waitForIdle()
        }
        val t1 = System.nanoTime()
        softenRipples()
        if (view.width <= 0 || view.height <= 0) {
            // A window just opened (an Activity started by a tap) and not laid out yet: nothing new to show.
            // The page keeps what it shows; animating, so the stream asks again until the window has a size.
            val kept = live ?: throw Contradicted("the window is not laid out yet")
            val out = JSONObject().put("type", "settled").put("seq", seq).put("slot", "live").put("live", true)
                .put("animating", true).put("sync", -1).put("width", kept.width).put("height", kept.height)
            return Triple(out, kept, -1)
        }
        SurfaceLayers.page = page
        val surface = LiveSurface.of(view, live, page).also { live = it }
        if (liveStale && livePressed) liveUntil = android.os.SystemClock.uptimeMillis() + 1000
        livePressed = false
        val settling = android.os.SystemClock.uptimeMillis() < liveUntil
        val sync = surface.draw(force = liveStale || settling || frontMoved, ::phase)
        liveStale = false
        frontMoved = false
        val t2 = System.nanoTime()
        val out = JSONObject().put("type", "settled").put("seq", seq).put("slot", "live").put("live", true)
            .put("animating", surface.animating || settling)
            .put("sync", sync)
            .put("frameMs", (t1 - t0) / 1e6).put("drawMs", (t2 - t1) / 1e6)
            .put("width", surface.width).put("height", surface.height)
        // A SurfaceView on screen has a producer of its own (a game's GL thread, a video) that posts buffers
        // whatever the app's views do: the page comes back within a frame to take them, as a device's
        // compositor would. Without it the page stopped ticking before the producer's first buffer, and
        // showed nothing until a tap.
        // So does a page that composites the layers itself: their buffers reach it on their own, but the app's main
        // thread, which only runs in ticks, must keep running while a producer is on screen (what a producer posts
        // to it, a game's import telling its views). Such a tick is cheap: a buffer does not dirty the window.
        val wake = (listOfNotNull(wakeInMs()) + listOfNotNull(16L.takeIf { SurfaceLayers.any(view) })).minOrNull()
        // An app thread still at work (a model over a photo library, a download) will hand the main thread something
        // to show, and a page that ticks the renderer itself hears of it only by coming back. A stream looks by itself
        // (see [rewake]).
        val busy = !surface.animating && !settling && appThreadsBusy()
        val back = (listOfNotNull(wake) + listOfNotNull(BUSY_LOOK_MS.takeIf { busy && stream == null })).minOrNull()
        back?.let { out.put("wakeInMs", it) }
        SurfaceLayers.placed(view)?.let { out.put("layers", it) }
        // IDLE: nothing in this frame or after it can change the screen without new input — nothing moves
        // or settles, nothing is due on the main looper or Compose's clock, no finger is down and no app
        // thread may still post a result (see appThreadsBusy). A page may stop ticking at once then,
        // rather than ticking a rest period through for a result that cannot come. A SurfaceView's
        // producer keeps a wake, so such a page is never idle.
        if (!surface.animating && !settling && wake == null && !finger.held && !busy) out.put("idle", true)
        // A screen the app has started is still to come (the press that opened it plays first): the frames go on,
        // and the page is told, since the one that makes that screen is a long one.
        if (appInFront && app.opening) { out.put("opening", true).put("animating", true); out.remove("idle") }
        out.put("keyboard", keyboard.wanted(view)) // the app asked for a keyboard: the page shows its own
        if (benchKind == "text") out.put("text", FrameBench.text)
        if (benchKind == "timer") out.put("timer", JSONObject().put("delay", FrameBench.delayTicks).put("handler", FrameBench.handlerTicks))
        if (benchKind == "pinch") out.put("pinch", JSONObject().put("scale", FrameBench.scale.toDouble()).put("rotation", FrameBench.rotation.toDouble()))
        return Triple(out, surface, sync)
    }

    /**
     * NRP `frames {count, dtMs, anim, capture, slot?, text?}`: advance the clock [count] frames of
     * [dtMs] each and time every one, split in two: `javaMs`, the frame itself (Choreographer, Compose:
     * recompose, layout, record the drawing), and `captureMs`, drawing it to pixels (what a surface
     * would do every frame). `anim` is a bench animation (`draw`, `recompose`, `idle`: see [FrameBench],
     * shown alone while it runs) or `ripple`: tap `text` in `slot` and time the frames after it.
     * `capture`: `each` | `last` | `none`. `realMs`: wall time slept after each frame, untimed. The reply carries the last frame, like any settled.
     */
    private fun frames(seq: Int, m: JSONObject): JSONObject {
        val count = m.optInt("count", 30)
        val dt = m.optLong("dtMs", 16)
        val realMs = m.optLong("realMs", 0) // wall time to let pass after each frame (render-thread animators run on it)
        val anim = m.optString("anim", "draw")
        val capture = m.optString("capture", "each")
        val name = m.optString("slot")
        val started = System.nanoTime()
        when (anim) {
            "draw", "recompose", "idle" -> { benchKind = anim; settle() }
            "ripple" -> {
                if (slots[name] == null) throw Contradicted("ripple needs a mounted slot to tap")
                tap(name, m)
            }
            else -> throw Contradicted("frames anim '$anim': one of draw, recompose, idle, ripple")
        }
        try {
            val node = when {
                benchKind != null -> rule.onNodeWithTag(FrameBench.TAG)
                screen != null -> rule.onNodeWithTag(screenTag(screen!!.first))
                else -> rule.onNodeWithTag(tagOf(name))
            }
            val javaMs = JSONArray()
            val captureMs = JSONArray()
            val draws = JSONArray()
            val compositions = JSONArray()
            val angles = JSONArray()
            var last: Bitmap? = null
            for (i in 0 until count) {
                val d0 = FrameBench.draws
                val c0 = FrameBench.compositions
                val t0 = System.nanoTime()
                phase("frame") {
                    Snapshot.sendApplyNotifications()
                    rule.mainClock.advanceTimeBy(dt)
                    rule.waitForIdle()
                }
                if (realMs > 0) Thread.sleep(realMs)
                val t1 = System.nanoTime()
                if (frames && (capture == "each" || (capture == "last" && i == count - 1))) {
                    last = phase("capture") { node.captureToImage().asAndroidBitmap() }
                }
                val t2 = System.nanoTime()
                javaMs.put((t1 - t0) / 1e6)
                captureMs.put((t2 - t1) / 1e6)
                draws.put(FrameBench.draws - d0)
                compositions.put(FrameBench.compositions - c0)
                angles.put(FrameBench.angle.toDouble())
            }
            val out = JSONObject().put("type", "settled").put("seq", seq).put("slot", name.ifEmpty { "bench" })
                .put("anim", anim).put("dtMs", dt)
                .put("javaMs", javaMs).put("captureMs", captureMs)
                .put("draws", draws).put("compositions", compositions).put("angles", angles)
            val bitmap = last ?: return out.put("ms", (System.nanoTime() - started) / 1_000_000)
            return withFrame(out, seq, name.ifEmpty { "bench" }, bitmap, m.optString("frame", defaultFrame), started)
        } finally {
            if (benchKind != null) { benchKind = null; settle() }
        }
    }


    private companion object {
        const val SCREEN_TAG = "motu-screen"
        /** Compose's frame on the test clock (ms). */
        const val FRAME_MS = 16L
        /** The one-frame-per-slot arrangement's name (a screen's is its root target). */
        const val FRAMES = "motu:frames"
        /** A place no island fills (yet): the root lays out around nothing. */
        val NOTHING: @Composable () -> Unit = {}
    }

    private val motuDirect: Class<*>? by lazy {
        try { Class.forName("org.robolectric.internal.bytecode.MotuDirect") } catch (e: ClassNotFoundException) { null }
    }

    /** "robolectric 4.18.1", or what device this is when the renderer runs as an instrumented test. */
    private fun robolectricVersion(): String = try {
        "robolectric " + (Class.forName("org.robolectric.Robolectric").`package`?.implementationVersion ?: "4.18.1")
    } catch (e: ClassNotFoundException) {
        "device ${Build.MANUFACTURER} ${Build.MODEL}"
    }
}

/** Lay the content out and place it only when [placed]; otherwise it stays composed and takes no room. */
private fun Modifier.placedOnlyIf(placed: Boolean): Modifier = this.then(
    Modifier.layout { measurable, constraints ->
        if (!placed) return@layout layout(0, 0) {}
        val p = measurable.measure(constraints)
        layout(p.width, p.height) { p.place(0, 0) }
    }
)
