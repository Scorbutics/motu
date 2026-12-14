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
import java.net.InetSocketAddress
import java.security.MessageDigest
import java.util.Base64
import java.util.concurrent.LinkedBlockingQueue
import java.util.concurrent.TimeUnit
import org.java_websocket.WebSocket
import org.java_websocket.handshake.ClientHandshake
import org.java_websocket.server.WebSocketServer
import org.json.JSONObject
import org.junit.Assume
import org.junit.Rule
import org.junit.Test
import org.junit.runner.RunWith
import org.robolectric.annotation.Config
import org.robolectric.annotation.GraphicsMode
import org.robolectric.annotation.LooperMode

/**
 * The Android renderer: ONE warm Robolectric sandbox, ONE activity, content set ONCE and re-aimed by
 * swapping the slots it composes. It is a JUnit test only because that is how Robolectric boots; it
 * is skipped unless `-Pmotu.renderer=<port>` is given, so the app's own test runs never block on it.
 *
 * Threading: the WebSocket thread only ENQUEUES. Everything Android happens on this test thread
 * (Robolectric's main looper), one request at a time, each answered by exactly one settled or error.
 */
@RunWith(AndroidJUnit4::class)
@GraphicsMode(GraphicsMode.Mode.NATIVE)
@LooperMode(LooperMode.Mode.PAUSED)
@Config(sdk = [35], qualifiers = "w360dp-h640dp-xhdpi")
class MotuRenderer {

    @get:Rule
    val rule = createComposeRule()

    private class Slot(val target: String, val binding: IslandBinding, var seed: JSONObject, val generation: Int)

    private class Request(val conn: WebSocket, val msg: JSONObject)

    private val queue = LinkedBlockingQueue<Request>()

    /** slot name → what it renders; replaced immutably so Compose sees every change. */
    private var slots by mutableStateOf(sortedMapOf<String, Pair<Slot, Array<Any?>>>())
    private var generation = 0

    /** Which connection mounted each slot, so a client that goes away takes its slots with it. */
    private val owners = HashMap<String, WebSocket>()

    /** Output events raised by island lambdas while handling the current request. */
    private val pendingEvents = ArrayList<Pair<String, Pair<String, List<Any?>>>>()

    @Test
    fun serve() {
        val port = System.getProperty("motu.renderer").orEmpty().toIntOrNull()
        Assume.assumeTrue("not a renderer run (-Pmotu.renderer=<port>)", port != null)

        val server = object : WebSocketServer(InetSocketAddress("127.0.0.1", port!!)) {
            override fun onOpen(conn: WebSocket, handshake: ClientHandshake) {}
            override fun onClose(conn: WebSocket, code: Int, reason: String?, remote: Boolean) {
                queue.put(Request(conn, JSONObject().put("type", "closed")))
            }
            override fun onMessage(conn: WebSocket, message: String) {
                val msg = try { JSONObject(message) } catch (e: Exception) {
                    reply(conn, Nrp.error(-1, 1, "not JSON: ${e.message}")); return
                }
                queue.put(Request(conn, msg))
            }
            override fun onError(conn: WebSocket?, ex: Exception) { System.err.println("motu renderer: ${ex.message}") }
            override fun onStart() { println("MOTU_RENDERER_READY port=$port") }
        }
        server.isReuseAddr = true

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
        settle()
        server.start()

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
            reply(req.conn, answer)
        }
        server.stop(1000)
    }

    private fun handle(type: String, req: Request): JSONObject {
        val m = req.msg
        val seq = m.optInt("seq", -1)
        val name = m.optString("slot")
        return when (type) {
            "hello" -> Nrp.ready("robolectric ${robolectricVersion()}", Build.VERSION.SDK_INT)
            "mount" -> {
                if (name.isEmpty()) throw Contradicted("mount needs a slot")
                val target = m.getString("target")
                val binding = IslandBinding.resolve(target)
                put(name, Slot(target, binding, m.optJSONObject("seed") ?: JSONObject(), ++generation))
                owners[name] = req.conn
                settled(seq, name, started = System.nanoTime())
            }
            "keys" -> {
                val current = slots[name]?.first ?: throw Contradicted("keys for slot '$name', which is not mounted")
                val values = m.optJSONObject("values") ?: JSONObject()
                val merged = JSONObject(current.seed.toString())
                values.keys().forEach { merged.put(it, values.get(it)) }
                // Same generation: a key update recomposes, it does not remount (remembered state survives).
                put(name, Slot(current.target, current.binding, merged, current.generation))
                settled(seq, name, started = System.nanoTime())
            }
            "input" -> {
                if (slots[name] == null) throw Contradicted("input for slot '$name', which is not mounted")
                val started = System.nanoTime()
                when (val action = m.optString("action")) {
                    "tap" -> tap(name, m)
                    else -> throw Contradicted("input action '$action' is not supported yet")
                }
                settled(seq, name, started)
            }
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
    private fun reply(conn: WebSocket, msg: JSONObject) {
        if (!conn.isOpen) return
        try {
            conn.send(msg.toString())
        } catch (e: org.java_websocket.exceptions.WebsocketNotConnectedException) {
            // closed between the check and the send: same as above
        }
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
        rule.mainClock.advanceTimeByFrame()
        rule.waitForIdle()
    }

    private fun settled(seq: Int, name: String, started: Long): JSONObject {
        settle()
        val node = rule.onNodeWithTag(tagOf(name))
        val semantics = Semantics.describe(node.fetchSemanticsNode())
        val bitmap = node.captureToImage().asAndroidBitmap()
        val png = ByteArrayOutputStream().also { bitmap.compress(Bitmap.CompressFormat.PNG, 100, it) }.toByteArray()
        val sha = MessageDigest.getInstance("SHA-256").digest(png).joinToString("") { "%02x".format(it) }
        return JSONObject().put("type", "settled").put("seq", seq).put("slot", name)
            .put("png", Base64.getEncoder().encodeToString(png)).put("pngSha256", sha)
            .put("width", bitmap.width).put("height", bitmap.height)
            .put("density", rule.density.density.toDouble())
            .put("semantics", semantics)
            .put("ms", (System.nanoTime() - started) / 1_000_000)
    }

    private fun tagOf(slot: String) = "motu-slot:$slot"

    private fun robolectricVersion(): String =
        org.robolectric.Robolectric::class.java.`package`?.implementationVersion ?: "4.18.1"
}
