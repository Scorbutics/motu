// motu's lab adapter for the JVM (Kotlin): a product registers what it can be put into (states), made
// to do (actions) and what it reports (facts); motu enters, fires, reads and judges over the lab
// protocol (docs/proposals/lab-protocol.md). One file, the Kotlin and Java standard libraries only.
//
// A product does not copy this file: its build adds `$MOTU_LAB_ADAPTERS/kotlin` to a source set that
// exists only when motu starts it (MOTU_LAB set), so the adapter is always the one of the motu driving
// it. Transport: TCP on 127.0.0.1, the port announced in MOTU_LAB_PORT_FILE — a JVM product owns its
// stdio (a build tool, a test runner, a renderer printing its own lines).
//
//   val lab = MotuLab(product = "ledger", frame = { frameCount })
//   lab.state("group", mapOf("members" to mapOf("list" to "string"))) { p, ctx -> …; ctx.settled { idle() } }
//   lab.fact("balance", "int") { store.balance() }
//   lab.listen()
//   // on the product's own thread, once per frame / loop turn:  lab.frame()
//
// Requests are queued by the socket threads and HANDLED only in frame(), on the product's thread.
package dev.motu.lab

import java.io.BufferedReader
import java.io.File
import java.io.InputStreamReader
import java.io.PrintStream
import java.io.Writer
import java.net.InetAddress
import java.net.ServerSocket
import java.net.Socket
import java.util.concurrent.ConcurrentLinkedQueue
import java.util.concurrent.CopyOnWriteArrayList

const val PROTOCOL = 1
private val VERBS = listOf("describe", "enter", "fire", "advance", "read", "subscribe", "unsubscribe", "reset")

/** A request the product understands and cannot honour (an unknown map, a precondition of its own). */
class Refuse(message: String, val param: String? = null) : RuntimeException(message)

/** What a handler is given: `settled { … }` names the condition its answer waits for. */
class Settle {
    internal var until: (() -> Boolean)? = null
    fun settled(until: () -> Boolean) { this.until = until }
}

class MotuLab(
    private val product: String,
    private val frame: (() -> Long)? = null,
    private val settleDeadlineMs: Long = 5000,
    private val log: PrintStream? = System.err,
) {
    private class Entry(val params: Map<String, Any?>, val about: Map<String, Any?>, val run: (Map<String, Any?>, Settle) -> Unit) {
        val declared get() = mapOf("params" to params) + about
    }
    private class Fact(val type: Any, val read: () -> Any?)
    /** [watching]: fact -> last JSON sent to this peer. */
    private class Peer(val socket: Socket?, val out: Writer) { val watching = LinkedHashMap<String, String>() }
    private class Settling(val peer: Peer, val id: Any?, val what: String, val until: () -> Boolean, val deadline: Long)

    private val states = LinkedHashMap<String, Entry>()
    private val actions = LinkedHashMap<String, Entry>()
    private val facts = LinkedHashMap<String, Fact>()
    private var resetFn: ((Settle) -> Unit)? = null
    private var advanceFn: ((Int) -> Unit)? = null
    private val queue = ConcurrentLinkedQueue<Pair<Peer, Map<String, Any?>>>()
    private val settling = ArrayList<Settling>()
    private val peers = CopyOnWriteArrayList<Peer>()
    var port: Int = -1
        private set

    fun state(name: String, params: Map<String, Any?> = emptyMap(), enter: (Map<String, Any?>, Settle) -> Unit) = apply {
        Types.normalize(mapOf("record" to params)); states[name] = Entry(params, emptyMap(), enter)
    }
    /** [note]: one line for a person, what this state is. */
    fun state(name: String, params: Map<String, Any?>, note: String, enter: (Map<String, Any?>, Settle) -> Unit) = apply {
        Types.normalize(mapOf("record" to params)); states[name] = Entry(params, mapOf("note" to note), enter)
    }
    fun action(name: String, params: Map<String, Any?> = emptyMap(), fire: (Map<String, Any?>, Settle) -> Unit) = apply {
        Types.normalize(mapOf("record" to params)); actions[name] = Entry(params, emptyMap(), fire)
    }
    fun action(name: String, params: Map<String, Any?>, note: String, fire: (Map<String, Any?>, Settle) -> Unit) = apply {
        Types.normalize(mapOf("record" to params)); actions[name] = Entry(params, mapOf("note" to note), fire)
    }
    /** [calls]: the outside calls it changes the answers of. [setting]: the fact that says what it was last set to. */
    fun action(name: String, params: Map<String, Any?>, note: String, calls: List<String>?, setting: String?, fire: (Map<String, Any?>, Settle) -> Unit) = apply {
        Types.normalize(mapOf("record" to params))
        actions[name] = Entry(params, mapOf("note" to note, "calls" to calls, "setting" to setting).filterValues { it != null }, fire)
    }
    fun fact(name: String, type: Any, read: () -> Any?) = apply { Types.normalize(type); facts[name] = Fact(type, read) }
    fun reset(fn: (Settle) -> Unit) = apply { resetFn = fn }
    fun advance(fn: (Int) -> Unit) = apply { advanceFn = fn }

    fun manifest(): Map<String, Any?> = linkedMapOf(
        "protocol" to PROTOCOL,
        "product" to product,
        "states" to states.mapValues { it.value.declared },
        "actions" to actions.mapValues { it.value.declared },
        "facts" to facts.mapValues { mapOf("type" to it.value.type) },
        "capabilities" to listOfNotNull(resetFn?.let { "reset" }, advanceFn?.let { "advance" }, frame?.let { "frames" }),
    )

    /** Listen on 127.0.0.1 (port 0: the system chooses), announce the port, accept motu. */
    fun listen(port: Int = System.getenv("MOTU_LAB_PORT")?.toIntOrNull() ?: 0) = apply {
        val server = ServerSocket(port, 8, InetAddress.getLoopbackAddress())
        this.port = server.localPort
        System.getenv("MOTU_LAB_PORT_FILE")?.let { file ->
            // Written aside, then renamed: a reader never sees half a port.
            val partial = File("$file.partial"); partial.writeText(this.port.toString()); partial.renameTo(File(file))
        }
        log?.println("motu-lab: $product listening on 127.0.0.1:${this.port}")
        current = this
        Thread({
            while (true) {
                val socket = try { server.accept() } catch (e: Exception) { break }
                val peer = Peer(socket, socket.getOutputStream().bufferedWriter(Charsets.UTF_8))
                peers += peer
                Thread({ readPeer(peer) }, "motu-lab-peer").apply { isDaemon = true }.start()
            }
        }, "motu-lab-accept").apply { isDaemon = true }.start()
    }

    /**
     * A request from INSIDE the product's process — a host that already has its own channel to motu (the
     * Android renderer's page connection) — handled in frame() like a socket's, its answer handed to
     * [reply] as one line. Pushed facts are for socket peers only: an in-process asker reads.
     */
    fun submit(line: String, reply: (String) -> Unit) {
        @Suppress("UNCHECKED_CAST")
        val msg = try { Json.parse(line) as? Map<String, Any?> } catch (e: Exception) { null }
            ?: return reply(Json.write(mapOf("id" to null, "ok" to false, "error" to mapOf("code" to "bad-request", "message" to "not a JSON object"))))
        val out = object : Writer() {
            private val text = StringBuilder()
            override fun write(cbuf: CharArray, off: Int, len: Int) { text.append(cbuf, off, len) }
            override fun flush() { val l = text.toString().trim(); text.setLength(0); if (l.isNotEmpty()) reply(l) }
            override fun close() {}
        }
        queue.add(Peer(null, out) to msg)
    }

    /** Once per frame, on the product's thread: handle what arrived, answer what settled, push what moved. */
    fun frame() {
        while (true) { val (peer, msg) = queue.poll() ?: break; handle(peer, msg) }
        checkSettling()
        pushChanges()
    }

    private fun readPeer(peer: Peer) {
        try {
            val reader = BufferedReader(InputStreamReader(peer.socket!!.getInputStream(), Charsets.UTF_8))
            while (true) {
                val line = reader.readLine() ?: break
                @Suppress("UNCHECKED_CAST")
                val msg = try { Json.parse(line) as? Map<String, Any?> } catch (e: Exception) { null } ?: continue
                queue.add(peer to msg)
            }
        } catch (_: Exception) {
        } finally {
            peers -= peer
            try { peer.socket?.close() } catch (_: Exception) {}
        }
    }

    private fun send(peer: Peer, msg: Map<String, Any?>) {
        try { synchronized(peer) { peer.out.write(Json.write(msg)); peer.out.write("\n"); peer.out.flush() } } catch (_: Exception) {}
    }

    private fun at(): Map<String, Any?> = frame?.let { mapOf("at" to it()) } ?: emptyMap()
    private fun answer(peer: Peer, id: Any?, body: Map<String, Any?> = emptyMap()) = send(peer, linkedMapOf<String, Any?>("id" to id, "ok" to true) + at() + body)
    private fun refuse(peer: Peer, id: Any?, code: String, message: String, param: String? = null) =
        send(peer, linkedMapOf("id" to id, "ok" to false, "error" to linkedMapOf<String, Any?>("code" to code, "message" to message).apply { if (param != null) put("param", param) }))

    private fun handle(peer: Peer, msg: Map<String, Any?>) {
        val id = msg["id"]
        val verb = msg["verb"] as? String
        if (verb !in VERBS) return refuse(peer, id, "unknown-verb", "\"$verb\" is not a protocol verb (${VERBS.joinToString(", ")})")
        try {
            when (verb) {
                "describe" -> answer(peer, id, mapOf("manifest" to manifest()))
                "enter", "fire" -> {
                    val name = msg[if (verb == "enter") "state" else "action"] as? String
                    val entry = (if (verb == "enter") states else actions)[name]
                        ?: return refuse(peer, id, if (verb == "enter") "unknown-state" else "unknown-action", "no ${if (verb == "enter") "state" else "action"} \"$name\"")
                    @Suppress("UNCHECKED_CAST")
                    val params = (msg["params"] as? Map<String, Any?>) ?: emptyMap()
                    val errors = Types.check(mapOf("record" to entry.params), params)
                    if (errors.isNotEmpty()) return refuse(peer, id, "bad-params", errors.joinToString("; "))
                    val ctx = Settle()
                    entry.run(params, ctx)
                    val until = ctx.until ?: return answer(peer, id)
                    settling += Settling(peer, id, name!!, until, System.currentTimeMillis() + settleDeadlineMs)
                }
                "advance" -> {
                    val fn = advanceFn ?: return refuse(peer, id, "missing-capability", "this product declares no `advance`")
                    val n = (msg["n"] as? Long)?.toInt()
                    if (n == null || n < 1) return refuse(peer, id, "bad-params", "n: wants a positive int")
                    fn(n); answer(peer, id)
                }
                "reset" -> {
                    val fn = resetFn ?: return refuse(peer, id, "missing-capability", "this product declares no `reset`")
                    val ctx = Settle()
                    fn(ctx)
                    val until = ctx.until ?: return answer(peer, id)
                    settling += Settling(peer, id, "reset", until, System.currentTimeMillis() + settleDeadlineMs)
                }
                "read" -> {
                    val f = facts[msg["fact"]] ?: return refuse(peer, id, "unknown-fact", "no fact \"${msg["fact"]}\"")
                    answer(peer, id, mapOf("value" to f.read()))
                }
                "subscribe" -> {
                    val name = msg["fact"] as? String
                    val f = facts[name] ?: return refuse(peer, id, "unknown-fact", "no fact \"$name\"")
                    peer.watching[name!!] = Json.write(f.read()); answer(peer, id)
                }
                "unsubscribe" -> { peer.watching.remove(msg["fact"] as? String); answer(peer, id) }
            }
        } catch (e: Refuse) {
            refuse(peer, id, "refused", e.message ?: "refused", e.param)
        } catch (e: Throwable) {
            refuse(peer, id, "failed", "$verb threw: ${e.javaClass.simpleName}: ${e.message}")
        }
    }

    private fun checkSettling() {
        val now = System.currentTimeMillis()
        for (s in settling.toList()) {
            val done = try { s.until() } catch (e: Refuse) {
                // What the product learns only once it runs is a refusal all the same.
                settling -= s; refuse(s.peer, s.id, "refused", e.message ?: "refused", e.param); continue
            } catch (e: Throwable) {
                settling -= s; refuse(s.peer, s.id, "failed", "settled check threw: ${e.javaClass.simpleName}: ${e.message}"); continue
            }
            if (done) { settling -= s; answer(s.peer, s.id) }
            else if (now > s.deadline) { settling -= s; refuse(s.peer, s.id, "unsettled", "\"${s.what}\" did not settle within ${settleDeadlineMs}ms") }
        }
    }

    private fun pushChanges() {
        for (name in peers.flatMap { it.watching.keys }.distinct()) {
            val value = try { facts.getValue(name).read() } catch (_: Throwable) { continue }
            val json = Json.write(value)
            for (p in peers) if (p.watching.getOrDefault(name, json) != json) {
                p.watching[name] = json
                send(p, linkedMapOf<String, Any?>("event" to "fact", "fact" to name, "value" to value) + at())
            }
        }
    }

    companion object {
        /** The lab the product's frame hook drives. */
        @Volatile @JvmStatic var current: MotuLab? = null
    }
}

/** The protocol's type language: int number string bool json, `T?`, enums, records, {list}, {optional}. */
object Types {
    private val SCALARS = setOf("int", "number", "string", "bool", "json")

    sealed class T {
        data class Scalar(val name: String) : T()
        data class Optional(val of: T) : T()
        data class Enum(val values: List<Any?>) : T()
        data class ListOf(val of: T) : T()
        data class Record(val fields: Map<String, T>) : T()
    }

    fun normalize(type: Any?): T = when (type) {
        is String -> if (type.endsWith("?")) T.Optional(normalize(type.dropLast(1)))
            else if (type in SCALARS) T.Scalar(type) else throw IllegalArgumentException("\"$type\" is not a type")
        is List<*> -> T.Enum(type)
        is Map<*, *> -> {
            val keys = type.keys.map { it.toString() }
            when (keys) {
                listOf("list") -> T.ListOf(normalize(type["list"]))
                listOf("optional") -> T.Optional(normalize(type["optional"]))
                listOf("record") -> record(type["record"] as Map<*, *>)
                else -> record(type)
            }
        }
        else -> throw IllegalArgumentException("$type is not a type")
    }

    private fun record(fields: Map<*, *>) = T.Record(fields.entries.associate { it.key.toString() to normalize(it.value) })

    /** Every way `value` disagrees with `type`, as "path: why". Empty means it conforms. */
    fun check(type: Any?, value: Any?, path: String = "params"): List<String> =
        ArrayList<String>().also { walk(normalize(type), value, path, it) }

    private fun walk(t: T, v: Any?, path: String, errors: MutableList<String>) {
        when (t) {
            is T.Optional -> if (v != null) walk(t.of, v, path, errors)
            is T.Scalar -> {
                if (v == null) { errors += "$path: required ${t.name} is missing"; return }
                val ok = when (t.name) {
                    "int" -> v is Long || v is Int
                    "number" -> v is Number
                    "string" -> v is String
                    "bool" -> v is Boolean
                    else -> true
                }
                if (!ok) errors += "$path: wants ${if (t.name == "int") "an int" else "a ${t.name}"}, got ${Json.write(v)}"
            }
            is T.Enum -> if (v !in t.values) errors += "$path: wants one of ${t.values.joinToString(", ") { Json.write(it) }}, got ${Json.write(v)}"
            is T.ListOf -> if (v !is List<*>) errors += "$path: wants a list, got ${Json.write(v)}"
                else v.forEachIndexed { i, item -> walk(t.of, item, "$path[$i]", errors) }
            is T.Record -> {
                if (v !is Map<*, *>) { errors += "$path: wants a record, got ${Json.write(v)}"; return }
                for ((k, ft) in t.fields) walk(ft, v[k], "$path.$k", errors)
                for (k in v.keys) if (k.toString() !in t.fields) errors += "$path.$k: is not a field of this record"
            }
        }
    }
}

/** Just enough JSON for the protocol: objects keep their order; integers read as Long, others as Double. */
object Json {
    fun write(v: Any?): String = StringBuilder().also { write(v, it) }.toString()

    private fun write(v: Any?, b: StringBuilder) {
        when (v) {
            null -> b.append("null")
            is Boolean -> b.append(v)
            is Int, is Long, is Short, is Byte -> b.append(v)
            is Double -> if (v.isFinite()) { if (v % 1.0 == 0.0 && kotlin.math.abs(v) < 1e15) b.append(v.toLong()) else b.append(v) } else b.append("null")
            is Float -> write(v.toDouble(), b)
            is Number -> b.append(v.toString())
            is String -> string(v, b)
            is Map<*, *> -> { b.append('{'); var first = true; for ((k, x) in v) { if (!first) b.append(','); first = false; string(k.toString(), b); b.append(':'); write(x, b) }; b.append('}') }
            is Iterable<*> -> { b.append('['); var first = true; for (x in v) { if (!first) b.append(','); first = false; write(x, b) }; b.append(']') }
            is Array<*> -> write(v.asList(), b)
            is Enum<*> -> string(v.name, b)
            else -> string(v.toString(), b)
        }
    }

    private fun string(s: String, b: StringBuilder) {
        b.append('"')
        for (c in s) when {
            c == '"' -> b.append("\\\"")
            c == '\\' -> b.append("\\\\")
            c == '\n' -> b.append("\\n")
            c == '\r' -> b.append("\\r")
            c == '\t' -> b.append("\\t")
            c < ' ' -> b.append(String.format("\\u%04x", c.code))
            else -> b.append(c)
        }
        b.append('"')
    }

    fun parse(text: String): Any? = Parser(text).run { val v = value(); ws(); if (i != s.length) fail("trailing text"); v }

    private class Parser(val s: String) {
        var i = 0
        fun fail(why: String): Nothing = throw IllegalArgumentException("JSON at $i: $why")
        fun ws() { while (i < s.length && s[i].isWhitespace()) i++ }
        fun value(): Any? {
            ws()
            if (i >= s.length) fail("unexpected end")
            return when (val c = s[i]) {
                '{' -> obj()
                '[' -> arr()
                '"' -> str()
                't' -> lit("true", true)
                'f' -> lit("false", false)
                'n' -> lit("null", null)
                else -> if (c == '-' || c.isDigit()) num() else fail("unexpected '$c'")
            }
        }
        fun lit(word: String, v: Any?): Any? { if (!s.startsWith(word, i)) fail("expected $word"); i += word.length; return v }
        fun obj(): Map<String, Any?> {
            val m = LinkedHashMap<String, Any?>(); i++; ws()
            if (s.getOrNull(i) == '}') { i++; return m }
            while (true) {
                ws(); if (s.getOrNull(i) != '"') fail("expected a key")
                val k = str(); ws(); if (s.getOrNull(i) != ':') fail("expected ':'"); i++
                m[k] = value(); ws()
                when (s.getOrNull(i)) { ',' -> i++; '}' -> { i++; return m }; else -> fail("expected ',' or '}'") }
            }
        }
        fun arr(): List<Any?> {
            val l = ArrayList<Any?>(); i++; ws()
            if (s.getOrNull(i) == ']') { i++; return l }
            while (true) {
                l += value(); ws()
                when (s.getOrNull(i)) { ',' -> i++; ']' -> { i++; return l }; else -> fail("expected ',' or ']'") }
            }
        }
        fun str(): String {
            val b = StringBuilder(); i++
            while (true) {
                if (i >= s.length) fail("unterminated string")
                when (val c = s[i++]) {
                    '"' -> return b.toString()
                    '\\' -> when (val e = s[i++]) {
                        'n' -> b.append('\n'); 't' -> b.append('\t'); 'r' -> b.append('\r'); 'b' -> b.append('\b'); 'f' -> b.append('\u000c')
                        'u' -> { b.append(s.substring(i, i + 4).toInt(16).toChar()); i += 4 }
                        else -> b.append(e)
                    }
                    else -> b.append(c)
                }
            }
        }
        fun num(): Any {
            val start = i
            if (s[i] == '-') i++
            while (i < s.length && (s[i].isDigit() || s[i] in ".eE+-")) i++
            val t = s.substring(start, i)
            return if (t.any { it in ".eE" }) t.toDouble() else t.toLongOrNull() ?: t.toDouble()
        }
    }
}
