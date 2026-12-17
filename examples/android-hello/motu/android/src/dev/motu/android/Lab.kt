package dev.motu.android

import org.json.JSONObject

/**
 * The app's LAB (motu's lab protocol, docs/proposals/lab-protocol.md): the states it can be put into, the
 * actions it can be made to do and the facts it reports, written by the APP in `<motuHome>/lab` on motu's
 * JVM adapter (`$MOTU_LAB_ADAPTERS/kotlin`). motu.gradle compiles both into the renderer only when motu
 * starts it with MOTU_LAB set, so the lab exists in no other run, and never in the app itself.
 *
 * The renderer makes it once — `dev.motu.android.MotuAppLab(LabHost)` — and frames it once per turn of its
 * loop, on the thread the app's main looper runs on: a lab request is handled between two NRP requests,
 * never during one.
 */
fun interface RendererLab {
    fun frame()

    companion object {
        fun load(host: LabHost): RendererLab? {
            if (System.getenv("MOTU_LAB").isNullOrEmpty()) return null
            val cls = try { Class.forName("dev.motu.android.MotuAppLab") } catch (_: ClassNotFoundException) {
                println("MOTU_LAB is set, and this app has no lab (dev.motu.android.MotuAppLab in <motuHome>/lab): none served")
                return null
            }
            return cls.getConstructor(LabHost::class.java).newInstance(host) as RendererLab
        }
    }
}

/**
 * What the renderer gives an app's lab: the app as it runs here, through NRP `app`'s own actions (launch,
 * tap, back, state, device…) — the navigation, the result delivery and the settling a page gets, not a second
 * copy of them. A request the app cannot honour (no such button, the app not running) is [LabRefused].
 */
class LabHost internal constructor(private val app: () -> AppMode) {
    fun app(action: String, params: JSONObject = JSONObject()): JSONObject =
        try { app().handle(-1, JSONObject(params.toString()).put("action", action)) }
        catch (e: Contradicted) { throw LabRefused(e.message ?: "refused") }
}

class LabRefused(message: String) : RuntimeException(message)
