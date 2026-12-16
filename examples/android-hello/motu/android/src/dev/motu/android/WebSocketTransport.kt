package dev.motu.android

import java.net.InetSocketAddress
import org.java_websocket.WebSocket
import org.java_websocket.drafts.Draft
import org.java_websocket.exceptions.InvalidDataException
import org.java_websocket.exceptions.WebsocketNotConnectedException
import org.java_websocket.framing.CloseFrame
import org.java_websocket.handshake.ClientHandshake
import org.java_websocket.handshake.ServerHandshakeBuilder
import org.java_websocket.server.WebSocketServer

/**
 * NRP over a WebSocket server on 127.0.0.1:[port]. Loaded by name (see [Transports]).
 * `-Pmotu.renderer.host=0.0.0.0` (run-renderer.sh: MOTU_RENDERER_HOST) also serves it on the LAN, for a
 * lagoon opened on a phone — whatever reaches it drives the app, so it is opt-in.
 *
 * WHICH PAGES may drive it: `-Dmotu.renderer.origins=<origin>,…` (MOTU_RENDERER_ORIGINS for
 * run-renderer.sh). A renderer on a person's own computer is reachable by EVERY
 * site their browser opens, so `motu renderer` always sets it: the lagoon hosts it knows, and
 * `localhost` — any http(s) page on localhost or 127.0.0.1, which is `motu lagoon serve`. A browser
 * page from anywhere else is refused at the handshake. A client that sends no Origin is not a browser
 * page (a CLI, a check), and a page cannot leave it out. Unset, every page is let in, as before.
 */
const val HEARTBEAT_MS = 3000L

class WebSocketTransport(private val port: Int) : Transport {
    private var server: WebSocketServer? = null
    private val clients = HashMap<WebSocket, Client>()

    private fun clientOf(conn: WebSocket): Client = synchronized(clients) {
        clients.getOrPut(conn) {
            object : Client {
                override val isOpen get() = conn.isOpen
                override fun send(text: String) {
                    // A client may go away with a request in flight; its answer is dropped.
                    try { conn.send(text) } catch (e: WebsocketNotConnectedException) {}
                }
                override fun sendBinary(bytes: ByteArray) {
                    try { conn.send(bytes) } catch (e: WebsocketNotConnectedException) {}
                }
            }
        }
    }

    override fun start(onMessage: (Client, String) -> Unit, onClose: (Client) -> Unit, onReady: (String) -> Unit) {
        server = object : WebSocketServer(InetSocketAddress(System.getProperty("motu.renderer.host")?.ifBlank { null } ?: "127.0.0.1", port)) {
            override fun onWebsocketHandshakeReceivedAsServer(conn: WebSocket, draft: Draft, request: ClientHandshake): ServerHandshakeBuilder {
                val origin = request.getFieldValue("Origin").orEmpty()
                if (!originAllowed(origin)) {
                    System.err.println("motu renderer: refused a page from $origin (not in motu.renderer.origins)")
                    throw InvalidDataException(CloseFrame.POLICY_VALIDATION, "origin $origin is not allowed")
                }
                return super.onWebsocketHandshakeReceivedAsServer(conn, draft, request)
            }
            override fun onOpen(conn: WebSocket, handshake: ClientHandshake) {}
            override fun onClose(conn: WebSocket, code: Int, reason: String?, remote: Boolean) {
                onClose(clientOf(conn))
                synchronized(clients) { clients.remove(conn) }
            }
            override fun onMessage(conn: WebSocket, message: String) = onMessage(clientOf(conn), message)
            override fun onError(conn: WebSocket?, ex: Exception) { System.err.println("motu renderer: ${ex.message}") }
            override fun onStart() = onReady("port=$port")
        }.apply {
            isReuseAddr = true
            isTcpNoDelay = true // small frames go at once, not when Nagle has gathered enough
            start()
        }
        // The heartbeat: every few seconds, from this thread, whatever the sandbox is doing (see Liveness).
        // It also keeps a proxy or tunnel from closing a socket that only waits.
        heart = java.util.concurrent.Executors.newSingleThreadScheduledExecutor { r -> Thread(r, "motu-heartbeat").apply { isDaemon = true } }
            .apply {
                scheduleAtFixedRate({
                    val beat = Liveness.heartbeat()
                    for (c in synchronized(clients) { clients.values.toList() }) if (c.isOpen) c.send(beat)
                }, HEARTBEAT_MS, HEARTBEAT_MS, java.util.concurrent.TimeUnit.MILLISECONDS)
            }
    }

    private var heart: java.util.concurrent.ScheduledExecutorService? = null

    override fun stop() {
        heart?.shutdownNow()
        server?.stop(1000)
    }
}

/** [origin] may drive the renderer under `motu.renderer.origins` (see [WebSocketTransport]). */
internal fun originAllowed(origin: String, allowed: String? = System.getProperty("motu.renderer.origins")): Boolean {
    val list = allowed.orEmpty().split(',').map { it.trim().trimEnd('/') }.filter { it.isNotEmpty() }
    if (list.isEmpty() || origin.isEmpty()) return true
    if ("localhost" in list && Regex("^https?://(localhost|127\\.0\\.0\\.1|\\[::1\\])(:\\d+)?$").matches(origin)) return true
    return origin.trimEnd('/') in list
}
