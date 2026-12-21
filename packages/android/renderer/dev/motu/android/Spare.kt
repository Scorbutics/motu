package dev.motu.android

import java.io.BufferedReader
import java.io.InputStreamReader
import java.net.InetAddress
import java.net.ServerSocket

/**
 * A SPARE renderer (`-Dmotu.spare=true`, MOTU_RENDERER_SPARE=1): started by a renderer hub before any page
 * asks for it, it boots everything a state does not change — the JVM, Robolectric's Android, the app's
 * classes — and stops where a state begins: before the app's data is placed (AppData) and before anything
 * of the app is shown. There it waits, on its own port, for the hub to say which state it is:
 *
 *   hub → `MOTU_ASSIGN <token> <snapshot>` (no snapshot: the app's own data)   spare → `OK`, then starts
 *   hub → `MOTU_STOP <token>`                                                   spare → `OK`, then ends
 *
 * The hub closes first, so the port is free again for the renderer's own server at once. A line without
 * the hub's token is refused (`REFUSED`) and the spare keeps waiting.
 */
internal object Spare {
    sealed interface Told
    class Assigned(val snapshot: String) : Told
    object Stop : Told

    val asked: Boolean get() = System.getProperty("motu.spare") == "true"

    fun await(port: Int, token: String): Told {
        // What booting left behind, collected before the wait: a full collection gives the heap back
        // (measured on PSDK: a waiting spare at 455 MB without it).
        repeat(2) { System.gc() }
        ServerSocket(port, 4, InetAddress.getLoopbackAddress()).use { server ->
            println("MOTU_RENDERER_SPARE port=$port waiting for a state")
            while (true) {
                server.accept().use { sock ->
                    val line = BufferedReader(InputStreamReader(sock.getInputStream())).readLine().orEmpty()
                    val parts = line.split(' ', limit = 3)
                    val out = sock.getOutputStream()
                    val told: Told? = when {
                        parts.getOrNull(1) != token -> null
                        parts[0] == "MOTU_ASSIGN" -> Assigned(parts.getOrNull(2).orEmpty().trim())
                        parts[0] == "MOTU_STOP" -> Stop
                        else -> null
                    }
                    out.write((if (told == null) "REFUSED\n" else "OK\n").toByteArray())
                    out.flush()
                    if (told != null) {
                        // Until the hub hangs up: its side of the connection is the one left waiting.
                        try { while (sock.getInputStream().read() >= 0) Unit } catch (_: java.io.IOException) {}
                        return told
                    }
                }
            }
        }
    }
}
