package dev.motu.android

import java.io.File
import org.json.JSONArray
import org.json.JSONObject

/**
 * A RECORDING of the renderer: every request it answered, with everything it sent for it (events, then
 * the settled answer or the error), appended as one JSON line — `{conn, request, replies}`, the same
 * lines every platform's renderer writes (the iOS one: swift/Sources/MotuProtocol `Recorder`).
 * `motu lagoon publish --native-recorded <file>` turns them into a page whose native islands answer from
 * them with no renderer anywhere (@motujs/native-islands/recorded). Off unless [path] is given
 * (MOTU_RECORD, or -Pmotu.record).
 */
class Recorder(path: String?) {
    private val file = path?.takeIf { it.isNotEmpty() }?.let(::File)

    val isRecording: Boolean get() = file != null

    fun record(conn: Int, request: JSONObject, replies: List<JSONObject>) {
        val f = file ?: return
        val line = JSONObject().put("conn", conn).put("request", request).put("replies", JSONArray(replies))
        // Appended at the end as it is NOW: the file may have been emptied since (a recorder restarted by hand).
        synchronized(this) { f.appendText(line.toString() + "\n") }
    }
}
