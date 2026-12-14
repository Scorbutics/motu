package dev.motu.android

import android.graphics.Bitmap
import android.os.Build
import androidx.compose.foundation.layout.Box
import androidx.compose.foundation.layout.Column
import androidx.compose.runtime.getValue
import androidx.compose.runtime.key
import androidx.compose.runtime.mutableStateOf
import androidx.compose.runtime.setValue
import androidx.compose.runtime.snapshots.Snapshot
import androidx.compose.ui.Modifier
import androidx.compose.ui.graphics.asAndroidBitmap
import androidx.compose.ui.platform.testTag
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
@Config(sdk = [35], qualifiers = "w360dp-h640dp-xhdpi")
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

    private class Slot(val target: String, val binding: IslandBinding, var seed: JSONObject, val generation: Int)

    private class Request(val conn: Client, val msg: JSONObject)

    private val queue = LinkedBlockingQueue<Request>()

    /** slot name → what it renders; replaced immutably so Compose sees every change. */
    private var slots by mutableStateOf(sortedMapOf<String, Pair<Slot, Array<Any?>>>())
    private var generation = 0

    /** Which connection mounted each slot, so a client that goes away takes its slots with it. */
    private val owners = HashMap<String, Client>()

    /** Frames need NATIVE graphics; a renderer without them answers with semantics alone. */
    private val frames = System.getProperty("motu.frames") != "false"

    /**
     * How a frame travels. `png` (the default): encoded, hashed and base64'd into the reply, for a
     * client on the other end of a socket. `raw` (only on a page transport): the bitmap's pixels go to
     * the page through `PageBridge.frame`, which draws them into a canvas and hashes them itself — no
     * encode, no decode. A request can ask for either with `"frame": "png" | "raw"`.
     */
    private val pageTransport = System.getProperty("motu.transport") == "page"
    private val defaultFrame = System.getProperty("motu.frameFormat") ?: "png"

    /** -Dmotu.countNatives=true (browser classpath only): which native-graphics calls each request made. */
    private val countNatives = System.getProperty("motu.countNatives") == "true"
    private val nativeCounter by lazy { Class.forName("org.robolectric.internal.bytecode.MotuNativeCount") }

    /**
     * -Dmotu.phases=true: each request's reply carries `phases`, the renderer's wall time per step (settle,
     * capture, encode …). On a page transport each step also calls `PageBridge.mark`, so the page can
     * split its own counters (native calls, upcalls into Java) by the same steps.
     */
    private val timingPhases by lazy { System.getProperty("motu.phases") == "true" } // lazy: a device sets it in serve()
    private val markPage by lazy { timingPhases && System.getProperty("motu.transport") == "page" }
    private val phases = LinkedHashMap<String, Long>()

    private inline fun <T> phase(name: String, block: () -> T): T {
        if (!timingPhases) return block()
        if (markPage) PageBridge.mark(name)
        val t = System.nanoTime()
        try {
            return block()
        } finally {
            phases[name] = (phases[name] ?: 0L) + (System.nanoTime() - t) / 1000
            if (markPage) PageBridge.mark("")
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
        val booted = System.nanoTime()
        trace("test body entered")

        rule.mainClock.autoAdvance = false
        rule.setContent {
            Column {
                for ((name, entry) in slots) {
                    val (slot, args) = entry
                    key(name, slot.generation) {
                        Box(Modifier.testTag(tagOf(name))) {
                            MotuProviders { slot.binding.Render(args) }
                        }
                    }
                }
            }
        }
        trace("setContent returned")
        settle()
        trace("first settle done")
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
                if (where == "page") PageBridge.send(JSONObject().put("type", "booted").put("sandboxMs", ms).toString())
            },
        )

        while (true) {
            val req = queue.poll(200, TimeUnit.MILLISECONDS) ?: continue
            val type = req.msg.optString("type")
            if (type == "shutdown") break
            val seq = req.msg.optInt("seq", -1)
            if (type == "closed") {
                // The client went away: its slots go with it, and nobody is left to answer.
                owners.filterValues { it === req.conn }.keys.toList().forEach { owners.remove(it); removeSlot(it) }
                settle()
                continue
            }
            val answer = try {
                handle(type, req)
            } catch (e: Contradicted) {
                Nrp.error(seq, 1, e.message ?: "contradicted")
            } catch (e: Throwable) {
                // A composition that threw may have left its slot broken: drop it so the sandbox stays usable.
                req.msg.optString("slot").takeIf { it.isNotEmpty() }?.let { removeSlot(it) }
                Nrp.error(seq, 1, "${e.javaClass.simpleName}: ${e.message}")
            }
            for ((slot, ev) in pendingEvents) reply(req.conn, Nrp.event(seq, slot, ev.first, ev.second))
            pendingEvents.clear()
            reply(req.conn, withPhases(answer))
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
        return when (type) {
            "hello" -> Nrp.ready(robolectricVersion(), Build.VERSION.SDK_INT)
            "mount" -> {
                if (name.isEmpty()) throw Contradicted("mount needs a slot")
                val target = m.getString("target")
                val binding = IslandBinding.resolve(target)
                put(name, Slot(target, binding, m.optJSONObject("seed") ?: JSONObject(), ++generation))
                owners[name] = req.conn
                settled(seq, name, started = System.nanoTime(), frame = m.optString("frame", defaultFrame))
            }
            "keys" -> {
                val current = slots[name]?.first ?: throw Contradicted("keys for slot '$name', which is not mounted")
                val values = m.optJSONObject("values") ?: JSONObject()
                val merged = JSONObject(current.seed.toString())
                values.keys().forEach { merged.put(it, values.get(it)) }
                // Same generation: a key update recomposes, it does not remount (remembered state survives).
                put(name, Slot(current.target, current.binding, merged, current.generation))
                settled(seq, name, started = System.nanoTime(), frame = m.optString("frame", defaultFrame))
            }
            "input" -> {
                if (slots[name] == null) throw Contradicted("input for slot '$name', which is not mounted")
                val started = System.nanoTime()
                when (val action = m.optString("action")) {
                    "tap" -> phase("tap") { tap(name, m) }
                    else -> throw Contradicted("input action '$action' is not supported yet")
                }
                settled(seq, name, started, frame = m.optString("frame", defaultFrame))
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
        if (conn.isOpen) conn.send(msg.toString())
    }

    private fun put(name: String, slot: Slot) {
        val args = slot.binding.arguments(slot.seed) { output, detail -> pendingEvents += name to (output to detail) }
        slots = sortedMapOf<String, Pair<Slot, Array<Any?>>>().apply { putAll(slots); put(name, slot to args) }
    }

    private fun removeSlot(name: String) {
        if (name in slots) slots = sortedMapOf<String, Pair<Slot, Array<Any?>>>().apply { putAll(slots); remove(name) }
    }

    private fun tap(name: String, m: JSONObject) {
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
        } catch (e: AssertionError) {
            throw Contradicted("tap in '$name': ${e.message?.lineSequence()?.firstOrNull()}")
        }
    }

    /** Drain the looper and Compose, one frame at a time, until nothing is pending. Time never runs on its own. */
    private fun settle() {
        // A state write reaches Compose only once its snapshot is applied; THEN a frame can compose it.
        Snapshot.sendApplyNotifications()
        rule.waitForIdle()
        trace("  settle: idle")
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
        trace("  settle: frame")
    }

    private fun settled(seq: Int, name: String, started: Long, frame: String = defaultFrame): JSONObject {
        phase("settle") { settle() }
        val node = rule.onNodeWithTag(tagOf(name))
        val semantics = phase("semantics") { Semantics.describe(node.fetchSemanticsNode()) }
        val out = JSONObject().put("type", "settled").put("seq", seq).put("slot", name)
            .put("semantics", semantics).put("density", rule.density.density.toDouble())
        if (!frames) return out.put("ms", (System.nanoTime() - started) / 1_000_000)
        val bitmap = phase("capture") { node.captureToImage().asAndroidBitmap() }
        if (frame == "raw") {
            if (!pageTransport) throw Contradicted("frame 'raw' needs the page transport; ask for 'png'")
            val w = bitmap.width
            val h = bitmap.height
            // Unpremultiplied 0xAARRGGBB, one native call; the page swizzles it into a canvas.
            val pixels = phase("pixels") { IntArray(w * h).also { bitmap.getPixels(it, 0, w, 0, 0, w, h) } }
            phase("handoff") { PageBridge.frame(seq, name, w, h, pixels) }
            return JSONObject().put("type", "settled").put("seq", seq).put("slot", name)
                .put("frame", "raw").put("width", w).put("height", h)
                .put("density", rule.density.density.toDouble())
                .put("semantics", semantics)
                .put("ms", (System.nanoTime() - started) / 1_000_000)
        }
        val png = phase("png") { ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray() }
        val sha = phase("sha") { MessageDigest.getInstance("SHA-256").digest(png).joinToString("") { "%02x".format(it) } }
        val b64 = phase("base64") { Base64.getEncoder().encodeToString(png) }
        return JSONObject().put("type", "settled").put("seq", seq).put("slot", name)
            .put("png", b64).put("pngSha256", sha)
            .put("width", bitmap.width).put("height", bitmap.height)
            .put("density", rule.density.density.toDouble())
            .put("semantics", semantics)
            .put("ms", (System.nanoTime() - started) / 1_000_000)
    }

    private fun tagOf(slot: String) = "motu-slot:$slot"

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
