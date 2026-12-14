package dev.motu.android

import org.json.JSONArray
import org.json.JSONObject

/**
 * Native Renderer Protocol, v0 (POC). JSON text frames over one WebSocket.
 *
 *   lagoon → renderer   hello {v}                       → ready
 *                       mount {seq, slot, target, seed} → settled | error
 *                       keys  {seq, slot, values}       → settled | error
 *                       input {seq, slot, action:"tap", node? | text?} → event* then settled | error
 *                       unmount {seq, slot}             → settled
 *                       bench {seq, budgetMs?, only?}   → settled {bench: {case: {nsPerOp, ops}}}
 *                       shutdown                        → (process exits)
 *   renderer → lagoon   ready, settled {seq, slot, png, pngSha256, semantics{text, nodes}, ms},
 *                       event {seq, slot, name, detail[]}, error {seq, code, message}
 *
 * mount / keys / input may carry `frame: "png" | "raw"`. `raw` exists only on the page transport: the
 * pixels go to the page through `PageBridge.frame` just before a settled {…, frame:"raw", width,
 * height} that carries no png.
 *
 * The one rule: every mount / keys / input / unmount is answered by exactly ONE settled or ONE error.
 * Error codes keep motu's exit semantics: 1 = contradicted, fix something; 2 = could not run, retry.
 */
object Nrp {
    const val VERSION = 0

    fun ready(renderer: String, sdk: Int) = JSONObject()
        .put("type", "ready").put("v", VERSION).put("platform", "android")
        .put("renderer", renderer).put("sdk", sdk)

    fun event(seq: Int, slot: String, name: String, detail: List<Any?>) = JSONObject()
        .put("type", "event").put("seq", seq).put("slot", slot).put("name", name)
        .put("detail", JSONArray().also { a -> detail.forEach { a.put(it ?: JSONObject.NULL) } })

    fun error(seq: Int, code: Int, message: String) = JSONObject()
        .put("type", "error").put("seq", seq).put("code", code).put("message", message)
}

/** Raised for a request the renderer understood but cannot honour: answered as error code 1. */
class Contradicted(message: String) : RuntimeException(message)
