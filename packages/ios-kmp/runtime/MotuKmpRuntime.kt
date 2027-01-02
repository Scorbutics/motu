@file:OptIn(ExperimentalForeignApi::class, ExperimentalNativeApi::class)
@file:Suppress("unused", "ktlint")

package dev.motu.kmp

import kotlin.concurrent.AtomicInt
import kotlin.experimental.ExperimentalNativeApi
import kotlin.native.CName
import kotlinx.cinterop.ByteVar
import kotlinx.cinterop.CFunction
import kotlinx.cinterop.COpaquePointer
import kotlinx.cinterop.COpaquePointerVar
import kotlinx.cinterop.CPointer
import kotlinx.cinterop.ExperimentalForeignApi
import kotlinx.cinterop.StableRef
import kotlinx.cinterop.addressOf
import kotlinx.cinterop.asStableRef
import kotlinx.cinterop.get
import kotlinx.cinterop.invoke
import kotlinx.cinterop.pointed
import kotlinx.cinterop.readBytes
import kotlinx.cinterop.usePinned
import kotlinx.cinterop.value
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.flow.Flow
import kotlinx.coroutines.launch
import kotlinx.coroutines.suspendCancellableCoroutine
import platform.posix.memcpy

// The app-independent half of the bridge the processor generates (packages/ios-kmp/README.md): what
// KotlinRuntime.swift calls. A Kotlin value crosses as a HANDLE (a StableRef), null as a null pointer. A
// handle has ONE owner: whoever receives it. Swift gives it back with motu_kt_dispose, or passes a new one to
// a thunk, which takes it.

internal fun motuGive(value: Any?): COpaquePointer? = value?.let { StableRef.create(it).asCPointer() }

/** An argument: the handle's value, the handle spent. */
internal fun motuTake(handle: COpaquePointer?): Any? {
    val ref = handle?.asStableRef<Any>() ?: return null
    return ref.get().also { ref.dispose() }
}

/** A receiver: the handle's value, the handle still the Swift object's. */
internal fun motuPeek(handle: COpaquePointer?): Any = handle!!.asStableRef<Any>().get()

@CName("motu_kt_dispose")
fun motuDispose(handle: COpaquePointer?) { handle?.asStableRef<Any>()?.dispose() }

/** Another handle of the same object: what a Swift object passes as an argument, keeping its own. */
@CName("motu_kt_retain")
fun motuRetain(handle: COpaquePointer?): COpaquePointer? = handle?.let { motuGive(motuPeek(it)) }

@CName("motu_kt_equals")
fun motuEquals(a: COpaquePointer?, b: COpaquePointer?): Boolean = motuPeek(a) == motuPeek(b)

@CName("motu_kt_hash")
fun motuHash(a: COpaquePointer?): Int = motuPeek(a).hashCode()

@CName("motu_kt_describe")
fun motuDescribe(a: COpaquePointer?): COpaquePointer? = motuGive(motuPeek(a).toString())

// Strings and bytes cross as UTF-8 / raw bytes with a length: a string may hold a zero.
@CName("motu_kt_string")
fun motuString(bytes: COpaquePointer?, size: Int): COpaquePointer? = motuGive(motuRead(bytes, size).decodeToString())

@CName("motu_kt_string_bytes")
fun motuStringBytes(handle: COpaquePointer?): COpaquePointer? = motuGive((motuTake(handle) as String).encodeToByteArray())

@CName("motu_kt_bytes")
fun motuBytes(bytes: COpaquePointer?, size: Int): COpaquePointer? = motuGive(motuRead(bytes, size))

@CName("motu_kt_bytes_size")
fun motuBytesSize(handle: COpaquePointer?): Int = (motuPeek(handle) as ByteArray).size

@CName("motu_kt_bytes_read")
fun motuBytesRead(handle: COpaquePointer?, into: COpaquePointer?) {
    val bytes = motuPeek(handle) as ByteArray
    if (bytes.isNotEmpty()) bytes.usePinned { memcpy(into, it.addressOf(0), bytes.size.toULong()) }
}

@CName("motu_kt_bytes_set")
fun motuBytesSet(handle: COpaquePointer?, index: Int, value: Byte) { (motuPeek(handle) as ByteArray)[index] = value }

@Suppress("UNCHECKED_CAST")
private fun motuRead(bytes: COpaquePointer?, size: Int): ByteArray =
    if (size == 0 || bytes == null) ByteArray(0) else (bytes as CPointer<ByteVar>).readBytes(size)

// Arrays of 32-bit numbers: [kind] 26 is an IntArray, 27 a FloatArray, as [motuKind] says of them.
@CName("motu_kt_numbers")
fun motuNumbers(kind: Int, numbers: COpaquePointer?, count: Int): COpaquePointer? {
    val made: Any = if (kind == 26) IntArray(count) else FloatArray(count)
    return motuGive(made).also { if (count > 0) motuNumbersCopy(made) { at, size -> memcpy(at, numbers, size) } }
}

@CName("motu_kt_numbers_read")
fun motuNumbersRead(handle: COpaquePointer?, into: COpaquePointer?) {
    if (motuNumbersSize(handle) > 0) motuNumbersCopy(motuPeek(handle)) { at, size -> memcpy(into, at, size) }
}

private inline fun motuNumbersCopy(numbers: Any, copy: (COpaquePointer, ULong) -> Unit) {
    when (numbers) {
        is IntArray -> numbers.usePinned { copy(it.addressOf(0), numbers.size.toULong() * 4u) }
        else -> (numbers as FloatArray).usePinned { copy(it.addressOf(0), numbers.size.toULong() * 4u) }
    }
}

@CName("motu_kt_numbers_size")
fun motuNumbersSize(handle: COpaquePointer?): Int = motuPeek(handle).let { (it as? IntArray)?.size ?: (it as FloatArray).size }

@CName("motu_kt_numbers_get")
fun motuNumbersGet(handle: COpaquePointer?, index: Int): Double = motuPeek(handle).let { (it as? IntArray)?.get(index)?.toDouble() ?: (it as FloatArray)[index].toDouble() }

@CName("motu_kt_numbers_set")
fun motuNumbersSet(handle: COpaquePointer?, index: Int, value: Double) {
    when (val numbers = motuPeek(handle)) {
        is IntArray -> numbers[index] = value.toInt()
        else -> (numbers as FloatArray)[index] = value.toFloat()
    }
}

// Collections are copied across, as Kotlin's Objective-C export hands Swift an Array/Set/Dictionary.
@CName("motu_kt_list_new")
fun motuListNew(kind: Int): COpaquePointer? = motuGive(if (kind == 0) ArrayList<Any?>() else if (kind == 1) LinkedHashSet<Any?>() else LinkedHashMap<Any?, Any?>())

@Suppress("UNCHECKED_CAST")
@CName("motu_kt_list_add")
fun motuListAdd(list: COpaquePointer?, item: COpaquePointer?) { (motuPeek(list) as MutableCollection<Any?>).add(motuTake(item)) }

@Suppress("UNCHECKED_CAST")
@CName("motu_kt_map_put")
fun motuMapPut(map: COpaquePointer?, key: COpaquePointer?, value: COpaquePointer?) {
    (motuPeek(map) as MutableMap<Any?, Any?>)[motuTake(key)] = motuTake(value)
}

/** The collection's items, a map's as key, value, key, value: an array [motuItem] reads by index. */
@CName("motu_kt_items")
fun motuItems(handle: COpaquePointer?): COpaquePointer? = motuGive(
    when (val c = motuTake(handle)) {
        is Map<*, *> -> c.entries.flatMap { listOf(it.key, it.value) }
        is Collection<*> -> c.toList()
        else -> error("not a collection: $c")
    }.toTypedArray(),
)

@CName("motu_kt_items_size")
fun motuItemsSize(items: COpaquePointer?): Int = (motuPeek(items) as Array<*>).size

@CName("motu_kt_item")
fun motuItem(items: COpaquePointer?, index: Int): COpaquePointer? = motuGive((motuPeek(items) as Array<*>)[index])

// Numbers where Kotlin boxes them (nullable, a type argument): KotlinInt, KotlinLong… in Swift. [kind] is
// KotlinNumber.Kind's raw value.
@CName("motu_kt_box")
fun motuBox(kind: Int, integer: Long, real: Double): COpaquePointer? = motuGive(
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

@CName("motu_kt_kind")
fun motuKind(handle: COpaquePointer?): Int = when (motuPeek(handle)) {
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

@CName("motu_kt_integer")
fun motuInteger(handle: COpaquePointer?): Long = when (val v = motuPeek(handle)) {
    is Boolean -> if (v) 1 else 0
    is Char -> v.code.toLong()
    is UByte -> v.toLong()
    is UShort -> v.toLong()
    is UInt -> v.toLong()
    is ULong -> v.toLong()
    else -> (v as Number).toLong()
}

@CName("motu_kt_real")
fun motuReal(handle: COpaquePointer?): Double = when (val v = motuPeek(handle)) {
    is Number -> v.toDouble()
    else -> motuInteger(handle).toDouble()
}

@CName("motu_kt_enum_name")
fun motuEnumName(entry: COpaquePointer?): COpaquePointer? = motuGive((motuPeek(entry) as Enum<*>).name)

@CName("motu_kt_enum_ordinal")
fun motuEnumOrdinal(entry: COpaquePointer?): Int = (motuPeek(entry) as Enum<*>).ordinal

@CName("motu_kt_message")
fun motuMessage(error: COpaquePointer?): COpaquePointer? = motuGive((motuPeek(error) as Throwable).message)

@CName("motu_kt_stack")
fun motuStack(error: COpaquePointer?): COpaquePointer? = motuGive((motuPeek(error) as Throwable).stackTraceToString())

/** A thunk of a @Throws function: the error goes out through [error], and nothing is returned. */
internal inline fun motuThrows(error: CPointer<COpaquePointerVar>?, block: () -> COpaquePointer?): COpaquePointer? =
    try {
        block()
    } catch (e: Throwable) {
        error!!.pointed.value = motuGive(e)
        null
    }

// Coroutines. What a running call tells Swift, through one C function: (its context, which of these, the
// value, for an item the handle that asks for the next one). FINISHED is always the last: the context is freed.
private const val RESULT = 0
private const val ERROR = 1
private const val CANCELLED = 2
private const val ITEM = 3
private const val COMPLETE = 4
private const val FINISHED = 5

internal typealias MotuReport = CPointer<CFunction<(COpaquePointer?, Int, COpaquePointer?, COpaquePointer?) -> Unit>>

/** As KMP-NativeCoroutines' own default scope. */
private val motuScope = CoroutineScope(SupervisorJob() + Dispatchers.Default)

private fun motuLaunch(context: COpaquePointer?, report: MotuReport, block: suspend () -> Unit, error: Int): COpaquePointer? {
    val job = motuScope.launch {
        try {
            block()
        } catch (e: CancellationException) {
            throw e
        } catch (e: Throwable) {
            report(context, error, motuGive(e), null)
        }
    }
    job.invokeOnCompletion { cause ->
        if (cause is CancellationException) report(context, CANCELLED, motuGive(cause), null)
        report(context, FINISHED, null, null)
    }
    return motuGive(job)
}

/** A suspend function, called when Swift asks: its result, its error, or that it was cancelled. */
internal fun motuSuspend(context: COpaquePointer?, report: MotuReport, block: suspend () -> Any?): COpaquePointer? =
    motuLaunch(context, report, { report(context, RESULT, motuGive(block()), null) }, ERROR)

/** A Flow, collected when Swift asks: each item waits until Swift asks for the next. */
internal fun motuFlow(context: COpaquePointer?, report: MotuReport, flow: () -> Flow<Any?>): COpaquePointer? =
    motuLaunch(context, report, {
        flow().collect { item ->
            suspendCancellableCoroutine { cont ->
                val asked = AtomicInt(0)
                val next: () -> Unit = { if (asked.compareAndSet(0, 1)) cont.resumeWith(Result.success(Unit)) }
                report(context, ITEM, motuGive(item), motuGive(next))
            }
        }
        report(context, COMPLETE, null, null)
    }, ERROR)

@Suppress("UNCHECKED_CAST")
@CName("motu_kt_next")
fun motuNext(next: COpaquePointer?) { (motuPeek(next) as () -> Unit)() }

@CName("motu_kt_cancel")
fun motuCancel(job: COpaquePointer?) { (motuPeek(job) as Job).cancel() }
