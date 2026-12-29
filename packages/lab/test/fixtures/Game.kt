// The fake game again, on the JVM adapter (packages/lab/adapters/kotlin/MotuLab.kt): a warp REQUESTS a
// transfer the loop applies two frames later, so `enter` must not answer before it lands. It prints
// on stdout like a game's console, which is why the protocol never uses stdio.
//   --ignore-y   `warp` ignores its declared `y` (a manifest that over-promises)
import dev.motu.lab.MotuLab
import dev.motu.lab.Refuse

class Transfer(val map: Int, val x: Int, val y: Int, val due: Long)

fun main(args: Array<String>) {
    var map = 1; var x = 0; var y = 0; var frame = 0L
    var transfer: Transfer? = null
    var party: List<Map<String, Any?>> = emptyList()
    val ignoreY = "--ignore-y" in args
    val lab = MotuLab(product = "kotlin-game", frame = { frame }, settleDeadlineMs = 1000)
    lab.state("warp", mapOf("map" to "int", "x" to "int", "y" to "int?")) { p, ctx ->
        val m = (p["map"] as Number).toInt()
        if (m !in listOf(1, 2, 5, 6)) throw Refuse("no map $m", "map")
        transfer = Transfer(m, (p["x"] as Number).toInt(), if (ignoreY) 0 else (p["y"] as Number?)?.toInt() ?: 0, frame + 2)
        ctx.settled { transfer == null }
    }
    @Suppress("UNCHECKED_CAST")
    lab.state("party", mapOf("members" to mapOf("list" to mapOf("species" to "string", "level" to "int")))) { p, _ -> party = p["members"] as List<Map<String, Any?>> }
    lab.action("press", mapOf("button" to listOf("UP", "DOWN")), "one step", listOf("GET a.test/b"), "map.id") { p, _ -> y += if (p["button"] == "DOWN") 1 else -1 }
    lab.action("crash") { _, _ -> error("boom") }
    lab.fact("map.id", "int") { map }
    lab.fact("player.position", mapOf("x" to "int", "y" to "int")) { mapOf("x" to x, "y" to y) }
    lab.fact("party.size", "int") { party.size }
    lab.reset { _ -> map = 1; x = 0; y = 0; transfer = null; party = emptyList() }
    lab.listen()
    println("Command: ")
    while (true) {
        frame++
        transfer?.let { if (frame >= it.due) { map = it.map; x = it.x; y = it.y; transfer = null } }
        lab.frame()
        Thread.sleep(5)
    }
}
