package dev.motu.android

import org.json.JSONArray
import org.json.JSONObject

/**
 * Native Renderer Protocol, v0 (POC). JSON text frames over one WebSocket.
 *
 *   lagoon → renderer   hello {v}                       → ready
 *                       mount {seq, slot, target, seed, screen?} → settled | error
 *                       keys  {seq, slot, values}       → settled | error
 *                       input {seq, slot, action:"tap", node? | text?} → event* then settled | error
 *                       unmount {seq, slot}             → settled
 *                       bench {seq, budgetMs?, only?}   → settled {bench: {case: {nsPerOp, ops}}}
 *                       frames {seq, count?, dtMs?, anim, capture?, slot?, text?} → settled {javaMs[], captureMs[], draws[], …}
 *                       live {seq, bench?}               → settled (the live view shows a bench animation, or the screen)
 *                       tick {seq, dtMs}                 → settled {live, animating, frameMs, drawMs, frame:"rgba" | png}
 *                       input {…, action:"down" | "up", node? | text? | x,y} and keys {…, live:true}: LIVE
 *                         changes, answered without a frame (no settle): the next ticks show them.
 *                       input {…, action:"pointer", phase:"down"|"move"|"up"|"cancel", x, y}: a finger on the
 *                         window the device shows (window px), as touchscreen MotionEvents (see Finger). Live.
 *                       app {seq, action: "launch" {activity?, fresh?, state? (MotuStates)} | "tap" {node | text} | "back" | "state"
 *                         | "pointer" {phase, x, y}} — a pointer's down and moves are live ({live:true}); its up
 *                         answers at once too, unless the app started or finished an Activity with nothing moving. A
 *                         screen that opens while the press still shows comes up in a later tick: until then ticks
 *                         say {opening:true}, and the one that brings it carries the app's state (`app`).
 *                         → settled {slot:"app", stack[], activity, title, density, semantics, happened[]}: the APP
 *                         itself, its real Activities (see AppMode). happened: {kind:"finished", activity,
 *                         result}, {kind:"toast", text}, {kind:"intent", chooser, action, type, extras} (left
 *                         the app). While it runs, live / tick draw its top Activity's window.
 *                       input / app {…, action:"key", key:<DOM code>, ctrl?, alt?, shift?, meta?} and
 *                         {…, action:"text", text, composing?}: the page's keyboard (see Keyboard). Live.
 *                       display {seq, width?, height? (dp) | reset:true, app?} → settled {display:{width, height,
 *                         orientation, density}}: rotate / resize the device, a configuration change (see
 *                         Display); with app:true the reply is the app's, happened[] then carrying
 *                         {kind:"configuration", activity, recreated}. Ticks report wakeInMs (the app's next
 *                         task) and keyboard (the app wants one).
 *                       shutdown {token?}               → (process exits; a public renderer: only with its starter's token)
 *                       snapshot {name, token?}         → settled {snapshot: {name, path, files, bytes}}: the app's data kept as a starting state (AppData)
 *   renderer → lagoon   ready, settled {seq, slot, png, pngSha256, semantics{text, nodes}, ms, witness?},
 *                       witness: what the app did since the last answer — logs[], files[], db[], network[]
 *                       (see Witnesses),
 *                       event {seq, slot, name, detail[]}, error {seq, code, message}
 *
 * mount / keys / input may carry `frame: "png" | "raw"`. `raw` exists only on the page transport: the
 * pixels go to the page through [PageHost.frame] just before a settled {…, frame:"raw", width,
 * height} that carries no png.
 *
 * A SCREEN: mount may carry `screen: {root, param}` — the region's declared root (the app's own
 * composable, e.g. `dev.example.hello.GroupScreenKt.GroupScreen`) and the parameter of it this
 * island fills. The renderer then composes the root once, at the window's size, with every placed
 * island in its place; each settled for a placed slot carries the WHOLE screen as its frame, plus
 * `screen` (the root) and `at: [left, top, width, height]`, where the slot sits in it (device px).
 * Its semantics stay relative to the slot. `places: {slot: [l, t, w, h]}` gives every placed slot's
 * position, since one slot changing size moves the others. A renderer holds every arrangement asked
 * for (each screen, and the one-frame-per-slot view), composed, and shows the FRONT one, as a device
 * holds Activities: a request naming a slot brings its arrangement to the front.
 *
 * The one rule: every mount / keys / input / unmount is answered by exactly ONE settled or ONE error.
 * Error codes keep motu's exit semantics: 1 = contradicted, fix something; 2 = could not run, retry.
 */
object Nrp {
    const val VERSION = 0

    /** `app` is the application this renderer runs (its package): a page that expects another refuses it. */
    fun ready(seq: Int, renderer: String, sdk: Int, app: String, snapshot: String? = null) = JSONObject()
        .put("type", "ready").put("seq", seq).put("v", VERSION).put("platform", "android")
        .put("renderer", renderer).put("sdk", sdk).put("app", app).put("snapshot", snapshot ?: JSONObject.NULL)

    fun event(seq: Int, slot: String, name: String, detail: List<Any?>) = JSONObject()
        .put("type", "event").put("seq", seq).put("slot", slot).put("name", name)
        .put("detail", JSONArray().also { a -> detail.forEach { a.put(Values.encode(it) ?: it?.toString() ?: JSONObject.NULL) } })

    fun error(seq: Int, code: Int, message: String) = JSONObject()
        .put("type", "error").put("seq", seq).put("code", code).put("message", message)
}

/** Raised for a request the renderer understood but cannot honour: answered as error code 1. */
class Contradicted(message: String) : RuntimeException(message)
