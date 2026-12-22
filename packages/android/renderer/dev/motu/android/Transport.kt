package dev.motu.android

import java.io.BufferedReader
import java.io.InputStreamReader

/**
 * How NRP messages reach the renderer. The renderer itself is the same in every case: one request at a
 * time, answered by exactly one settled or error. Chosen by `-Dmotu.transport=`:
 *
 *   ws     a WebSocket server on 127.0.0.1:<motu.renderer> (the lagoon, the gate)        — the default
 *   stdio  one JSON message per line on stdin; replies on stdout prefixed `NRP `           — no network
 *   page   a page hosting the renderer's JVM (@motujs/android-browser, EXPERIMENTAL)      — a browser JVM
 *          loaded by name, like ws: compiled in only where that package is (see motu.gradle)
 */
interface Client {
    val isOpen: Boolean
    fun send(text: String)
    /** One binary message (a pushed live frame, see [LiveStream]); only a socket client takes them. */
    fun sendBinary(bytes: ByteArray): Unit = throw UnsupportedOperationException("this transport takes text only")
}

interface Transport {
    /** Start delivering messages. [onReady] is called once the transport accepts messages. */
    fun start(onMessage: (Client, String) -> Unit, onClose: (Client) -> Unit, onReady: (String) -> Unit)
    fun stop() {}
    /** The page hosting this JVM, when there is one (the in-browser renderer); null on every socket transport. */
    val page: PageHost? get() = null
}

/**
 * What a page that HOSTS the renderer's JVM offers beyond messages — the in-browser renderer
 * (@motujs/android-browser, experimental): frames handed over as pixels, the live view drawn on its own
 * canvas, phase marks for its counters. The renderer asks for these only through [Transport.page].
 */
interface PageHost {
    /** The sandbox is up, [sandboxMs] after the renderer started: a page has no stdout to watch. */
    fun booted(sandboxMs: Long)
    /** -Dmotu.phases=true: the renderer enters the step [phase] ("" = between steps). */
    fun mark(phase: String)
    /** One settled frame, before the reply that names it: unpremultiplied 0xAARRGGBB, row by row. */
    fun frame(seq: Int, slot: String, width: Int, height: Int, pixels: IntArray)
    /**
     * The same frame as the bitmap holds it: [pixels] a direct buffer of B G R A bytes (the host build's), premultiplied,
     * `width * 4` bytes a row (Bitmap.copyPixelsToBuffer, one copy, where [frame]'s getPixels converts
     * every pixel). False when this page cannot take it: then [frame].
     */
    fun framePremultiplied(seq: Int, slot: String, width: Int, height: Int, pixels: java.nio.ByteBuffer): Boolean = false
    /** One LIVE frame, in the surface's byte order, premultiplied (see [LiveSurface]). */
    fun frameRgba(seq: Int, width: Int, height: Int, rgba: IntArray)
    /** The same frame as bytes, when that is what the JVM already holds. */
    fun frameBytes(seq: Int, width: Int, height: Int, bytes: ByteArray)
    /** The live view goes on the page's own WebGL2 canvas (nothing is read back). */
    fun liveOnCanvas(): Boolean
    /**
     * Whether the page composites SurfaceView layers itself, as a device's compositor does: each queue's
     * buffers go to it as they are posted ([layer]), on the producer's thread, and the window's frames
     * leave a hole where the view is ([SurfaceLayers]). A page that does not: the window draws them.
     */
    fun layers(): Boolean = false
    /**
     * Layer [id]'s new buffer: [width] x [height], 4 bytes a pixel in the live frames' order. [opaque]: the queue's format
     * has no alpha (a SurfaceView's default, PixelFormat.OPAQUE), and the compositor ignores what the buffer has there.
     */
    fun layer(id: Int, width: Int, height: Int, pixels: java.nio.ByteBuffer, opaque: Boolean) {}
}

object Transports {
    fun fromSystem(): Transport? {
        val port = System.getProperty("motu.renderer").orEmpty().toIntOrNull()
        return when (System.getProperty("motu.transport") ?: if (port != null) "ws" else "") {
            // By name, so a browser JVM never loads the WebSocket library it does not have.
            "ws" -> Class.forName("dev.motu.android.WebSocketTransport")
                .getConstructor(Int::class.javaPrimitiveType).newInstance(port ?: 8787) as Transport
            "stdio" -> StdioTransport
            // By name too: the page transport lives with the in-browser renderer (@motujs/android-browser).
            "page" -> Class.forName("dev.motu.android.PageTransport").getField("INSTANCE").get(null) as Transport
            else -> null
        }
    }
}

object StdioTransport : Transport {
    private val out = object : Client {
        override val isOpen = true
        override fun send(text: String) = synchronized(System.out) { println("NRP $text"); System.out.flush() }
    }

    override fun start(onMessage: (Client, String) -> Unit, onClose: (Client) -> Unit, onReady: (String) -> Unit) {
        Thread({
            val input = BufferedReader(InputStreamReader(System.`in`))
            while (true) {
                val line = input.readLine() ?: break
                if (line.isNotBlank()) onMessage(out, line)
            }
            onClose(out)
        }, "motu-stdio").apply { isDaemon = true }.start()
        onReady("stdio")
    }
}

/**
 * What the renderer's sandbox thread is doing, for the heartbeat a socket sends from ITS thread: a page
 * then tells a link gone silent (no heartbeat) from a renderer that is alive but stuck on one request
 * (heartbeats, and the same request for ever) — a hung sandbox still answers the socket, so the page
 * could tell neither from "still working".
 */
object Liveness {
    @Volatile private var busy: String? = null
    @Volatile private var since = 0L

    fun working(what: String) { since = System.nanoTime(); busy = what }
    fun idle() { busy = null }

    fun heartbeat(): String {
        val what = busy
        val out = org.json.JSONObject().put("type", "alive")
        if (what != null) out.put("busy", what).put("ms", (System.nanoTime() - since) / 1_000_000)
        return out.toString()
    }
}
