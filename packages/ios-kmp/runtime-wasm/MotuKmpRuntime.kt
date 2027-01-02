@file:OptIn(kotlin.wasm.ExperimentalWasmInterop::class, kotlin.js.ExperimentalWasmJsInterop::class)
@file:Suppress("unused", "ktlint")

package dev.motu.kmp

import kotlin.wasm.WasmExport
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine

// MotuKmpRuntime.kt (runtime/) for the browser, where the Kotlin is a WebAssembly module beside the app's: a
// handle is an index into a table here, 0 for null, and the app's memory is reached through the page
// (packages/ios-wasm/lagoon/kotlin.js). Who owns a handle, and when, is the same.

private val table = ArrayList<Any?>().apply { add(null) }
private val free = ArrayList<Int>()

@JsFun("(p, n) => globalThis.motuKmp.string(p, n)")
private external fun memoryString(at: Int, size: Int): String
@JsFun("(p) => globalThis.motuKmp.byte(p)")
private external fun memoryByte(at: Int): Byte
@JsFun("(p) => globalThis.motuKmp.int(p)")
private external fun memoryInt(at: Int): Int
@JsFun("(p, v) => globalThis.motuKmp.setByte(p, v)")
private external fun setMemoryByte(at: Int, value: Byte)
@JsFun("(p, v) => globalThis.motuKmp.setInt(p, v)")
private external fun setMemoryInt(at: Int, value: Int)
@JsFun("(f, context, what, value, next) => globalThis.motuKmp.call(f, context, what, value, next)")
private external fun callReport(function: Int, context: Int, what: Int, value: Int, next: Int)

internal fun motuGive(value: Any?): Int {
    if (value == null) return 0
    val at = free.removeLastOrNull()
    if (at != null) { table[at] = value; return at }
    table.add(value)
    return table.size - 1
}

/** An argument: the handle's value, the handle spent. */
internal fun motuTake(handle: Int): Any? = if (handle == 0) null else table[handle].also { motuDispose(handle) }

/** A receiver: the handle's value, the handle still the Swift object's. */
internal fun motuPeek(handle: Int): Any = table[handle]!!

@WasmExport("motu_kt_dispose")
fun motuDispose(handle: Int) { if (handle != 0) { table[handle] = null; free.add(handle) } }

/** Another handle of the same object: what a Swift object passes as an argument, keeping its own. */
@WasmExport("motu_kt_retain")
fun motuRetain(handle: Int): Int = if (handle == 0) 0 else motuGive(motuPeek(handle))

@WasmExport("motu_kt_equals")
fun motuEquals(a: Int, b: Int): Int = if (motuPeek(a) == motuPeek(b)) 1 else 0

@WasmExport("motu_kt_hash")
fun motuHash(a: Int): Int = motuPeek(a).hashCode()

@WasmExport("motu_kt_describe")
fun motuDescribe(a: Int): Int = motuGive(motuPeek(a).toString())

// Strings and bytes cross as UTF-8 / raw bytes with a length: a string may hold a zero.
@WasmExport("motu_kt_string")
fun motuString(bytes: Int, size: Int): Int = motuGive(if (size == 0) "" else memoryString(bytes, size))

@WasmExport("motu_kt_string_bytes")
fun motuStringBytes(handle: Int): Int = motuGive((motuTake(handle) as String).encodeToByteArray())

@WasmExport("motu_kt_bytes")
fun motuBytes(bytes: Int, size: Int): Int = motuGive(motuRead(bytes, size))

@WasmExport("motu_kt_bytes_size")
fun motuBytesSize(handle: Int): Int = (motuPeek(handle) as ByteArray).size

@WasmExport("motu_kt_bytes_read")
fun motuBytesRead(handle: Int, into: Int) {
    val bytes = motuPeek(handle) as ByteArray
    for (i in bytes.indices) setMemoryByte(into + i, bytes[i])
}

@WasmExport("motu_kt_bytes_set")
fun motuBytesSet(handle: Int, index: Int, value: Int) { (motuPeek(handle) as ByteArray)[index] = value.toByte() }

private fun motuRead(bytes: Int, size: Int): ByteArray = ByteArray(size) { memoryByte(bytes + it) }

// Arrays of 32-bit numbers: [kind] 26 is an IntArray, 27 a FloatArray, as [motuKind] says of them.
@WasmExport("motu_kt_numbers")
fun motuNumbers(kind: Int, numbers: Int, count: Int): Int =
    motuGive(if (kind == 26) IntArray(count) { memoryInt(numbers + 4 * it) } else FloatArray(count) { Float.fromBits(memoryInt(numbers + 4 * it)) })

@WasmExport("motu_kt_numbers_read")
fun motuNumbersRead(handle: Int, into: Int) {
    when (val numbers = motuPeek(handle)) {
        is IntArray -> for (i in numbers.indices) setMemoryInt(into + 4 * i, numbers[i])
        else -> for ((i, number) in (numbers as FloatArray).withIndex()) setMemoryInt(into + 4 * i, number.toRawBits())
    }
}

@WasmExport("motu_kt_numbers_size")
fun motuNumbersSize(handle: Int): Int = motuPeek(handle).let { (it as? IntArray)?.size ?: (it as FloatArray).size }

@WasmExport("motu_kt_numbers_get")
fun motuNumbersGet(handle: Int, index: Int): Double = motuPeek(handle).let { (it as? IntArray)?.get(index)?.toDouble() ?: (it as FloatArray)[index].toDouble() }

@WasmExport("motu_kt_numbers_set")
fun motuNumbersSet(handle: Int, index: Int, value: Double) {
    when (val numbers = motuPeek(handle)) {
        is IntArray -> numbers[index] = value.toInt()
        else -> (numbers as FloatArray)[index] = value.toFloat()
    }
}

// Collections are copied across, as Kotlin's Objective-C export hands Swift an Array/Set/Dictionary.
@WasmExport("motu_kt_list_new")
fun motuListNew(kind: Int): Int = motuGive(if (kind == 0) ArrayList<Any?>() else if (kind == 1) LinkedHashSet<Any?>() else LinkedHashMap<Any?, Any?>())

@Suppress("UNCHECKED_CAST")
@WasmExport("motu_kt_list_add")
fun motuListAdd(list: Int, item: Int) { (motuPeek(list) as MutableCollection<Any?>).add(motuTake(item)) }

@Suppress("UNCHECKED_CAST")
@WasmExport("motu_kt_map_put")
fun motuMapPut(map: Int, key: Int, value: Int) {
    (motuPeek(map) as MutableMap<Any?, Any?>)[motuTake(key)] = motuTake(value)
}

/** The collection's items, a map's as key, value, key, value: an array [motuItem] reads by index. */
@WasmExport("motu_kt_items")
fun motuItems(handle: Int): Int = motuGive(
    when (val c = motuTake(handle)) {
        is Map<*, *> -> c.entries.flatMap { listOf(it.key, it.value) }
        is Collection<*> -> c.toList()
        else -> error("not a collection: $c")
    }.toTypedArray(),
)

@WasmExport("motu_kt_items_size")
fun motuItemsSize(items: Int): Int = (motuPeek(items) as Array<*>).size

@WasmExport("motu_kt_item")
fun motuItem(items: Int, index: Int): Int = motuGive((motuPeek(items) as Array<*>)[index])

// Numbers where Kotlin boxes them (nullable, a type argument): KotlinInt, KotlinLong… in Swift. [kind] is
// KotlinNumber.Kind's raw value.
@WasmExport("motu_kt_box")
fun motuBox(kind: Int, integer: Long, real: Double): Int = motuGive(
    when (kind) {
        0 -> integer != 0L
        1 -> integer.toByte()
        2 -> integer.toShort()
        3 -> integer.toInt()
        4 -> integer
        5 -> real.toFloat()
        6 -> real
        7 -> integer.toUByte()
        8 -> integer.toUShort()
        9 -> integer.toUInt()
        10 -> integer.toULong()
        11 -> integer.toInt().toChar()
        22 -> Unit
        else -> error("no such number: $kind")
    },
)

@WasmExport("motu_kt_kind")
fun motuKind(handle: Int): Int = when (motuPeek(handle)) {
    is Boolean -> 0
    is Byte -> 1
    is Short -> 2
    is Int -> 3
    is Long -> 4
    is Float -> 5
    is Double -> 6
    is UByte -> 7
    is UShort -> 8
    is UInt -> 9
    is ULong -> 10
    is Char -> 11
    is String -> 20
    is ByteArray -> 21
    is IntArray -> 26
    is FloatArray -> 27
    is Unit -> 22
    is Map<*, *> -> 25
    is Set<*> -> 24
    is Collection<*> -> 23
    else -> -1
}

@WasmExport("motu_kt_integer")
fun motuInteger(handle: Int): Long = when (val v = motuPeek(handle)) {
    is Boolean -> if (v) 1 else 0
    is Char -> v.code.toLong()
    is UByte -> v.toLong()
    is UShort -> v.toLong()
    is UInt -> v.toLong()
    is ULong -> v.toLong()
    else -> (v as Number).toLong()
}

@WasmExport("motu_kt_real")
fun motuReal(handle: Int): Double = when (val v = motuPeek(handle)) {
    is Number -> v.toDouble()
    else -> motuInteger(handle).toDouble()
}

@WasmExport("motu_kt_enum_name")
fun motuEnumName(entry: Int): Int = motuGive((motuPeek(entry) as Enum<*>).name)

@WasmExport("motu_kt_enum_ordinal")
fun motuEnumOrdinal(entry: Int): Int = (motuPeek(entry) as Enum<*>).ordinal

@WasmExport("motu_kt_message")
fun motuMessage(error: Int): Int = motuGive((motuPeek(error) as Throwable).message)

@WasmExport("motu_kt_stack")
fun motuStack(error: Int): Int = motuGive((motuPeek(error) as Throwable).stackTraceToString())

internal fun motuFail(error: Int, e: Throwable) = setMemoryInt(error, motuGive(e))

/** A thunk of a @Throws function: the error goes out through [error], and nothing is returned. */
internal inline fun motuThrows(error: Int, block: () -> Int): Int =
    try {
        block()
    } catch (e: Throwable) {
        motuFail(error, e)
        0
    }

// Coroutines. What a running call tells Swift, through one C function: (its context, which of these, the
// value, for an item the handle that asks for the next one). FINISHED is always the last: the context is freed.
private const val RESULT = 0
private const val ERROR = 1
private const val CANCELLED = 2
private const val ITEM = 3
private const val COMPLETE = 4
private const val FINISHED = 5

/** A C function of the app's: its index in the module's table. */
internal typealias MotuReport = Int
private operator fun MotuReport.invoke(context: Int, what: Int, value: Int, next: Int) = callReport(this, context, what, value, next)

/** As KMP-NativeCoroutines' own default scope. */
private val motuScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

private fun motuLaunch(context: Int, report: MotuReport, block: suspend () -> Unit, error: Int): Int {
    val job = motuScope.launch {
        try {
            block()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            report(context, error, motuGive(e), 0)
        }
    }
    job.invokeOnCompletion { cause ->
        if (cause is CancellationException) report(context, CANCELLED, motuGive(cause), 0)
        report(context, FINISHED, 0, 0)
    }
    return motuGive(job)
}

/** A suspend function, called when Swift asks: its result, its error, or that it was cancelled. */
internal fun motuSuspend(context: Int, report: MotuReport, block: suspend () -> Any?): Int =
    motuLaunch(context, report, { report(context, RESULT, motuGive(block()), 0) }, ERROR)

/** A Flow, collected when Swift asks: each item waits until Swift asks for the next. */
internal fun motuFlow(context: Int, report: MotuReport, flow: () -> Flow<Any?>): Int =
    motuLaunch(context, report, {
        flow().collect { item ->
            suspendCancellableCoroutine { cont ->
                var asked = false
                val next: () -> Unit = { if (!asked) { asked = true; cont.resumeWith(Result.success(Unit)) } }
                report(context, ITEM, motuGive(item), motuGive(next))
            }
        }
        report(context, COMPLETE, 0, 0)
    }, ERROR)

@Suppress("UNCHECKED_CAST")
@WasmExport("motu_kt_next")
fun motuNext(next: Int) { (motuPeek(next) as () -> Unit)() }

@WasmExport("motu_kt_cancel")
fun motuCancel(job: Int) { (motuPeek(job) as Job).cancel() }
