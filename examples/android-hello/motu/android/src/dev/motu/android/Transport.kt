package dev.motu.android

import java.io.BufferedReader
import java.io.InputStreamReader

/**
 * How NRP messages reach the renderer. The renderer itself is the same in every case: one request at a
 * time, answered by exactly one settled or error. Chosen by `-Dmotu.transport=`:
 *
 *   ws     a WebSocket server on 127.0.0.1:<motu.renderer> (the lagoon, the gate)        — the default
 *   stdio  one JSON message per line on stdin; replies on stdout prefixed `NRP `           — no network
 *   page   two natives the host page implements (`PageBridge.poll` / `send`)            — a browser JVM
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
}

object Transports {
    fun fromSystem(): Transport? {
        val port = System.getProperty("motu.renderer").orEmpty().toIntOrNull()
        return when (System.getProperty("motu.transport") ?: if (port != null) "ws" else "") {
            // By name, so a browser JVM never loads the WebSocket library it does not have.
            "ws" -> Class.forName("dev.motu.android.WebSocketTransport")
                .getConstructor(Int::class.javaPrimitiveType).newInstance(port ?: 8787) as Transport
            "stdio" -> StdioTransport
            "page" -> PageTransport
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

/** Implemented by the page that hosts a browser JVM (CheerpJ `natives`). Both are static natives. */
object PageBridge {
    /** The next message from the page; the native awaits until there is one. */
    @JvmStatic external fun poll(): String

    /** One message to the page. */
    @JvmStatic external fun send(message: String)

    /**
     * One frame, before the settled reply that names it: [pixels] are unpremultiplied 0xAARRGGBB, row by
     * row. The page receives them as a typed array over Java's own array, valid only during the call.
     */
    @JvmStatic external fun frame(seq: Int, slot: String, width: Int, height: Int, pixels: IntArray)

    /** One LIVE frame for the page: [rgba] in the surface's byte order (BGRA on the host build), premultiplied (see [LiveSurface]). Precedes the tick's settled. */
    @JvmStatic external fun frameRgba(seq: Int, width: Int, height: Int, rgba: IntArray)

    /** The same frame as bytes (4 per pixel, same order), when that is what the JVM already holds. */
    @JvmStatic external fun frameBytes(seq: Int, width: Int, height: Int, bytes: ByteArray)

    /**
     * The live view on the page's own WebGL2 canvas: true when the page has the GL native module
     * (`?gl`), which then gives the NEXT HardwareRenderer created the WebGL pipeline. Its frames are
     * on the canvas; nothing is read back.
     */
    @JvmStatic external fun liveOnCanvas(): Boolean

    /** -Dmotu.phases=true: the renderer enters the step [phase] ("" = between steps), for the page's counters. */
    @JvmStatic external fun mark(phase: String)
}

object PageTransport : Transport {
    private val page = object : Client {
        override val isOpen = true
        override fun send(text: String) = PageBridge.send(text)
    }

    override fun start(onMessage: (Client, String) -> Unit, onClose: (Client) -> Unit, onReady: (String) -> Unit) {
        Thread({
            while (true) onMessage(page, PageBridge.poll())
        }, "motu-page").apply { isDaemon = true }.start()
        onReady("page")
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
