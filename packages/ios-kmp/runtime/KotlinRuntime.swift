// What the generated module stands on (packages/ios-kmp): the classes Kotlin's Objective-C export gives every
// framework (KotlinBase, KotlinUnit, KotlinInt…), over handles of the Kotlin objects themselves.
//
// Differs from Apple's, where Linux has no Objective-C runtime: KotlinInt and its siblings are not NSNumber
// (what Swift asks of one is given below), an NSError is made here rather than by Kotlin, and Swift cannot
// implement a Kotlin interface for Kotlin to call.
import CMotuKmp
import Foundation

public typealias KHandle = UnsafeMutableRawPointer

/// A Kotlin object. Equality, hash and description are Kotlin's; released with the Swift object.
open class KotlinBase: NSObject {
    let handle: KHandle
    public required init(handle: KHandle) { self.handle = handle }
    deinit { motu_kt_dispose(handle) }

    /// Another handle, for a call to take: this object keeps its own.
    final func newHandle() -> KHandle? { motu_kt_retain(handle) }

    open override func isEqual(_ object: Any?) -> Bool {
        guard let other = object as? KotlinBase else { return false }
        return motu_kt_equals(handle, other.handle)
    }
    open override var hash: Int { Int(motu_kt_hash(handle)) }
    open override var description: String { kString(motu_kt_describe(handle)!) }
    open override var debugDescription: String { description }
}

public final class KotlinUnit: KotlinBase {
    public static let shared = KotlinUnit()
    public convenience init() { self.init(handle: motu_kt_box(22, 0, 0)!) }
}

open class KotlinEnum: KotlinBase, Comparable {
    public final var name: String { kString(motu_kt_enum_name(handle)!) }
    public final var ordinal: Int32 { motu_kt_enum_ordinal(handle) }
    public static func < (a: KotlinEnum, b: KotlinEnum) -> Bool { a.ordinal < b.ordinal }
}

public class KotlinThrowable: KotlinBase, Error {
    public final var message: String? { motu_kt_message(handle).map(kString) }
    public final func stackTrace() -> String { kString(motu_kt_stack(handle)!) }

    /// As Kotlin's own `Throwable.asNSError()` makes it.
    final func asError() -> Error {
        var info: [String: Any] = ["KotlinException": self]
        if let message { info[NSLocalizedDescriptionKey] = message }
        return NSError(domain: "KotlinException", code: 0, userInfo: info)
    }
}

public final class KotlinByteArray: KotlinBase {
    public convenience init(size: Int32) { self.init(handle: Data(count: Int(size)).kotlin) }
    public convenience init(data: Data) { self.init(handle: data.kotlin) }
    public var size: Int32 { motu_kt_bytes_size(handle) }
    public var data: Data {
        var data = Data(count: Int(size))
        data.withUnsafeMutableBytes { motu_kt_bytes_read(handle, $0.baseAddress) }
        return data
    }
    public func get(index: Int32) -> Int8 {
        precondition(index >= 0 && index < size, "index \(index) out of a KotlinByteArray of \(size)")
        return Int8(bitPattern: data[Int(index)])
    }
    public func set(index: Int32, value: Int8) { motu_kt_bytes_set(handle, index, value) }
}

/// Kotlin's IntArray. Not in Apple's: an array of Swift's, and back, in one go.
public final class KotlinIntArray: KotlinBase {
    public convenience init(size: Int32) { self.init([Int32](repeating: 0, count: Int(size))) }
    public convenience init(_ values: [Int32]) { self.init(handle: kNumbers(26, values)) }
    public var size: Int32 { motu_kt_numbers_size(handle) }
    public var values: [Int32] { kNumbers(handle, 0) }
    public func get(index: Int32) -> Int32 { kCheck(index, size); return Int32(motu_kt_numbers_get(handle, index)) }
    public func set(index: Int32, value: Int32) { kCheck(index, size); motu_kt_numbers_set(handle, index, Double(value)) }
}

/// Kotlin's FloatArray. The same.
public final class KotlinFloatArray: KotlinBase {
    public convenience init(size: Int32) { self.init([Float](repeating: 0, count: Int(size))) }
    public convenience init(_ values: [Float]) { self.init(handle: kNumbers(27, values)) }
    public var size: Int32 { motu_kt_numbers_size(handle) }
    public var values: [Float] { kNumbers(handle, 0) }
    public func get(index: Int32) -> Float { kCheck(index, size); return Float(motu_kt_numbers_get(handle, index)) }
    public func set(index: Int32, value: Float) { kCheck(index, size); motu_kt_numbers_set(handle, index, Double(value)) }
}

private func kCheck(_ index: Int32, _ size: Int32) { precondition(index >= 0 && index < size, "index \(index) out of a Kotlin array of \(size)") }
private func kNumbers<N>(_ kind: Int32, _ values: [N]) -> KHandle { values.withUnsafeBytes { motu_kt_numbers(kind, $0.baseAddress, Int32(values.count))! } }
private func kNumbers<N>(_ handle: KHandle, _ zero: N) -> [N] {
    var values = [N](repeating: zero, count: Int(motu_kt_numbers_size(handle)))
    values.withUnsafeMutableBytes { motu_kt_numbers_read(handle, $0.baseAddress) }
    return values
}

private extension Data {
    var kotlin: KHandle { withUnsafeBytes { motu_kt_bytes($0.baseAddress, Int32($0.count))! } }
}

// MARK: Numbers, where Kotlin boxes them

public class KotlinNumber: KotlinBase {
    public final var int64Value: Int64 { motu_kt_integer(handle) }
    public final var doubleValue: Double { motu_kt_real(handle) }
    public final var int8Value: Int8 { Int8(truncatingIfNeeded: int64Value) }
    public final var int16Value: Int16 { Int16(truncatingIfNeeded: int64Value) }
    public final var int32Value: Int32 { Int32(truncatingIfNeeded: int64Value) }
    public final var intValue: Int { Int(int64Value) }
    public final var uint8Value: UInt8 { UInt8(truncatingIfNeeded: int64Value) }
    public final var uint16Value: UInt16 { UInt16(truncatingIfNeeded: int64Value) }
    public final var uint32Value: UInt32 { UInt32(truncatingIfNeeded: int64Value) }
    public final var uint64Value: UInt64 { UInt64(bitPattern: int64Value) }
    public final var floatValue: Float { Float(doubleValue) }
    public final var boolValue: Bool { int64Value != 0 }
    public final var stringValue: String { description }
}

public final class KotlinBoolean: KotlinNumber, ExpressibleByBooleanLiteral {
    public convenience init(bool value: Bool) { self.init(handle: motu_kt_box(0, value ? 1 : 0, 0)!) }
    public convenience init(value: Bool) { self.init(bool: value) }
    public convenience init(booleanLiteral value: Bool) { self.init(bool: value) }
}
public final class KotlinByte: KotlinNumber { public convenience init(char value: Int8) { self.init(handle: motu_kt_box(1, Int64(value), 0)!) } }
public final class KotlinShort: KotlinNumber { public convenience init(short value: Int16) { self.init(handle: motu_kt_box(2, Int64(value), 0)!) } }
public final class KotlinInt: KotlinNumber, ExpressibleByIntegerLiteral {
    public convenience init(int value: Int32) { self.init(handle: motu_kt_box(3, Int64(value), 0)!) }
    public convenience init(value: Int32) { self.init(int: value) }
    public convenience init(integerLiteral value: Int32) { self.init(int: value) }
}
public final class KotlinLong: KotlinNumber, ExpressibleByIntegerLiteral {
    public convenience init(longLong value: Int64) { self.init(handle: motu_kt_box(4, value, 0)!) }
    public convenience init(value: Int64) { self.init(longLong: value) }
    public convenience init(integerLiteral value: Int64) { self.init(longLong: value) }
}
public final class KotlinFloat: KotlinNumber { public convenience init(float value: Float) { self.init(handle: motu_kt_box(5, 0, Double(value))!) } }
public final class KotlinDouble: KotlinNumber, ExpressibleByFloatLiteral {
    public convenience init(double value: Double) { self.init(handle: motu_kt_box(6, 0, value)!) }
    public convenience init(value: Double) { self.init(double: value) }
    public convenience init(floatLiteral value: Double) { self.init(double: value) }
}
public final class KotlinUByte: KotlinNumber { public convenience init(unsignedChar value: UInt8) { self.init(handle: motu_kt_box(7, Int64(value), 0)!) } }
public final class KotlinUShort: KotlinNumber { public convenience init(unsignedShort value: UInt16) { self.init(handle: motu_kt_box(8, Int64(value), 0)!) } }
public final class KotlinUInt: KotlinNumber { public convenience init(unsignedInt value: UInt32) { self.init(handle: motu_kt_box(9, Int64(value), 0)!) } }
public final class KotlinULong: KotlinNumber { public convenience init(unsignedLongLong value: UInt64) { self.init(handle: motu_kt_box(10, Int64(bitPattern: value), 0)!) } }
public final class KotlinChar: KotlinNumber { public convenience init(unichar value: UInt16) { self.init(handle: motu_kt_box(11, Int64(value), 0)!) } }

// What Swift's Foundation offers over an NSNumber (`Int(truncating: count)`).
public extension FixedWidthInteger {
    init(truncating number: KotlinNumber) { self.init(truncatingIfNeeded: number.int64Value) }
}
public extension Double { init(truncating number: KotlinNumber) { self = number.doubleValue } }
public extension Float { init(truncating number: KotlinNumber) { self = number.floatValue } }
public extension Bool { init(truncating number: KotlinNumber) { self = number.boolValue } }

// MARK: Values across (each `from Kotlin` spends the handle it is given)

func kString(_ handle: KHandle) -> String {
    let bytes = motu_kt_string_bytes(handle)
    defer { motu_kt_dispose(bytes) }
    let size = Int(motu_kt_bytes_size(bytes))
    return String(unsafeUninitializedCapacity: size) { motu_kt_bytes_read(bytes, $0.baseAddress); return size }
}

func kHandle(_ string: String) -> KHandle? {
    var string = string
    return string.withUTF8 { motu_kt_string($0.baseAddress, Int32($0.count)) }
}

func kList<T>(_ handle: KHandle, _ item: (KHandle) -> T) -> [T] {
    let items = motu_kt_items(handle)
    defer { motu_kt_dispose(items) }
    return (0..<motu_kt_items_size(items)).map { item(motu_kt_item(items, $0)!) }
}

func kMap<K: Hashable, V>(_ handle: KHandle, _ key: (KHandle) -> K, _ value: (KHandle) -> V) -> [K: V] {
    let items = motu_kt_items(handle)
    defer { motu_kt_dispose(items) }
    var map: [K: V] = [:]
    for i in stride(from: Int32(0), to: motu_kt_items_size(items), by: 2) { map[key(motu_kt_item(items, i)!)] = value(motu_kt_item(items, i + 1)!) }
    return map
}

/// A new Kotlin list (kind 0) or set (1).
func kHandle<C: Collection>(items: C, kind: Int32, _ item: (C.Element) -> KHandle?) -> KHandle? {
    let list = motu_kt_list_new(kind)
    for each in items { motu_kt_list_add(list, item(each)) }
    return list
}

func kHandle<K, V>(map: [K: V], _ key: (K) -> KHandle?, _ value: (V) -> KHandle?) -> KHandle? {
    let new = motu_kt_list_new(2)
    for (k, v) in map { motu_kt_map_put(new, key(k), value(v)) }
    return new
}

/// As the class Kotlin says the object is, which may be a subclass of the type it was returned as.
func kObject<T: KotlinBase>(_ handle: KHandle, _ type: T.Type) -> T {
    (kClass(motu_kt_type(handle)) as? T.Type ?? type).init(handle: handle)
}

/// A value known by its interface alone: its own class if that is exported, else motu's proxy.
func kInterface(_ handle: KHandle, _ proxy: (KHandle) -> KotlinBase) -> KotlinBase {
    kClass(motu_kt_type(handle))?.init(handle: handle) ?? proxy(handle)
}

func kAny(_ handle: KHandle) -> Any {
    switch motu_kt_kind(handle) {
    case 0: return KotlinBoolean(handle: handle)
    case 1: return KotlinByte(handle: handle)
    case 2: return KotlinShort(handle: handle)
    case 3: return KotlinInt(handle: handle)
    case 4: return KotlinLong(handle: handle)
    case 5: return KotlinFloat(handle: handle)
    case 6: return KotlinDouble(handle: handle)
    case 7: return KotlinUByte(handle: handle)
    case 8: return KotlinUShort(handle: handle)
    case 9: return KotlinUInt(handle: handle)
    case 10: return KotlinULong(handle: handle)
    case 11: return KotlinChar(handle: handle)
    case 20: return kString(handle)
    case 21: return KotlinByteArray(handle: handle)
    case 22: return KotlinUnit(handle: handle)
    case 23: return kList(handle, kAny)
    case 26: return KotlinIntArray(handle: handle)
    case 27: return KotlinFloatArray(handle: handle)
    default: return (kClass(motu_kt_type(handle)) ?? KotlinBase.self).init(handle: handle)
    }
}

func kHandle(any value: Any) -> KHandle? {
    switch value {
    case let value as KotlinBase: return value.newHandle()
    case let value as String: return kHandle(value)
    case let value as Bool: return motu_kt_box(0, value ? 1 : 0, 0)
    case let value as Int: return motu_kt_box(4, Int64(value), 0)
    case let value as Int32: return motu_kt_box(3, Int64(value), 0)
    case let value as Int64: return motu_kt_box(4, value, 0)
    case let value as Double: return motu_kt_box(6, 0, value)
    case let value as [Any]: return kHandle(items: value, kind: 0) { kHandle(any: $0) }
    default:
        fatalError("motu: a \(type(of: value)) cannot be given to Kotlin on Linux: only Kotlin's own objects, strings, numbers and lists of them (packages/ios-kmp/README.md)")
    }
}

// MARK: Coroutines

private let RESULT: Int32 = 0, ERROR: Int32 = 1, CANCELLED: Int32 = 2, ITEM: Int32 = 3, COMPLETE: Int32 = 4, FINISHED: Int32 = 5

/// What a running coroutine reports, kept until it has FINISHED.
private final class Listener {
    let heard: (_ what: Int32, _ value: KHandle?, _ next: KHandle?) -> Void
    init(_ heard: @escaping (Int32, KHandle?, KHandle?) -> Void) { self.heard = heard }
}

/// A handle that is only called through (the job, an item's `next`), freed with the closure that holds it.
private final class Held {
    let handle: KHandle?
    init(_ handle: KHandle?) { self.handle = handle }
    deinit { motu_kt_dispose(handle) }
}

typealias KStart = (_ context: UnsafeMutableRawPointer, _ report: @escaping MotuReport) -> KHandle?

private func start(_ start: KStart, _ heard: @escaping (Int32, KHandle?, KHandle?) -> Void) -> () -> KotlinUnit {
    let context = Unmanaged.passRetained(Listener(heard)).toOpaque()
    let job = Held(start(context) { context, what, value, next in
        let listener = Unmanaged<Listener>.fromOpaque(context!)
        if what == FINISHED { listener.release() } else { listener.takeUnretainedValue().heard(what, value, next) }
    })
    return {
        motu_kt_cancel(job.handle)
        return KotlinUnit.shared
    }
}

private func error(_ handle: KHandle?) -> Error { KotlinThrowable(handle: handle!).asError() }

func kSuspend<T>(_ call: @escaping KStart, _ value: @escaping (KHandle?) -> T) -> (
    _ onResult: @escaping (T, KotlinUnit) -> KotlinUnit, _ onError: @escaping (Error, KotlinUnit) -> KotlinUnit,
    _ onCancelled: @escaping (Error, KotlinUnit) -> KotlinUnit
) -> () -> KotlinUnit {
    { onResult, onError, onCancelled in
        start(call) { what, h, _ in
            switch what {
            case RESULT: _ = onResult(value(h), KotlinUnit.shared)
            case ERROR: _ = onError(error(h), KotlinUnit.shared)
            default: _ = onCancelled(error(h), KotlinUnit.shared)
            }
        }
    }
}

func kFlow<T>(_ call: @escaping KStart, _ value: @escaping (KHandle?) -> T) -> (
    _ onItem: @escaping (T, @escaping () -> KotlinUnit, KotlinUnit) -> KotlinUnit, _ onComplete: @escaping (Error?, KotlinUnit) -> KotlinUnit,
    _ onCancelled: @escaping (Error, KotlinUnit) -> KotlinUnit
) -> () -> KotlinUnit {
    { onItem, onComplete, onCancelled in
        start(call) { what, h, next in
            switch what {
            case ITEM:
                let held = Held(next)
                _ = onItem(value(h), { motu_kt_next(held.handle); return KotlinUnit.shared }, KotlinUnit.shared)
            case COMPLETE: _ = onComplete(nil, KotlinUnit.shared)
            case ERROR: _ = onComplete(error(h), KotlinUnit.shared)
            default: _ = onCancelled(error(h), KotlinUnit.shared)
            }
        }
    }
}

/// A suspend function as Swift's `async`: cancelled with the task that awaits it.
func kAsync<T>(_ call: @escaping KStart, _ value: @escaping (KHandle?) -> T) async throws -> T {
    let cancel = Cancel()
    return try await withTaskCancellationHandler {
        try await withCheckedThrowingContinuation { continuation in
            var answered = false
            cancel.set(start(call) { what, h, _ in
                // Cancelled in the moment after it answered: once is enough.
                if answered { motu_kt_dispose(h); return }
                answered = true
                if what == RESULT { continuation.resume(returning: value(h)) } else { continuation.resume(throwing: error(h)) }
            })
        }
    } onCancel: { cancel.now() }
}

private final class Cancel: @unchecked Sendable {
    private let lock = NSLock()
    private var cancel: (() -> KotlinUnit)?
    private var asked = false
    func set(_ cancel: @escaping () -> KotlinUnit) {
        lock.lock(); self.cancel = cancel; let asked = asked; lock.unlock()
        if asked { _ = cancel() }
    }
    func now() {
        lock.lock(); asked = true; let cancel = cancel; lock.unlock()
        _ = cancel?()
    }
}

func kThrows(_ call: (UnsafeMutablePointer<UnsafeMutableRawPointer?>) -> KHandle?) throws -> KHandle? {
    var thrown: UnsafeMutableRawPointer?
    let result = call(&thrown)
    if let thrown { throw KotlinThrowable(handle: thrown).asError() }
    return result
}
