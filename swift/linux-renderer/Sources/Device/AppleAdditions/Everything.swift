// Foundation's and Darwin's names that Linux's have not, which packages and apps write beside the ordinary ones.
public import CoreFoundation
#if canImport(Dispatch)
public import Dispatch
#endif
public import Foundation
#if canImport(FoundationNetworking)
public import FoundationNetworking
#endif

/// A framework's error, which is an NSError on iOS (`SKError.paymentCancelled`): of its domain, with its code.
public protocol NSErrorBridged: CustomNSError {}
extension NSErrorBridged {
    public var userInfo: [String: Any] { errorUserInfo }
    public var _nsError: NSError { self as NSError }
}
extension NSError { public typealias UserInfoKey = String }

extension ProcessInfo {
    /// The app is never suspended here: the work is done, off the main thread, and never expires.
    public func performExpiringActivity(withReason reason: String, using block: @escaping @Sendable (Bool) -> Void) {
        #if canImport(Dispatch)
        DispatchQueue.global().async { block(false) }
        #else
        block(false)
        #endif
    }
}

extension UndoManager {
    public var undoMenuItemTitle: String { undoMenuTitle(forUndoActionName: undoActionName) }
    public var redoMenuItemTitle: String { redoMenuTitle(forUndoActionName: redoActionName) }
    public func undoMenuTitle(forUndoActionName actionName: String) -> String { actionName.isEmpty ? "Undo" : "Undo \(actionName)" }
    public func redoMenuTitle(forUndoActionName actionName: String) -> String { actionName.isEmpty ? "Redo" : "Redo \(actionName)" }
}

#if canImport(Dispatch)
extension DispatchTime {
    public func distance(to other: DispatchTime) -> DispatchTimeInterval { .nanoseconds(Int(Int64(bitPattern: other.uptimeNanoseconds &- uptimeNanoseconds))) }
    public func advanced(by n: DispatchTimeInterval) -> DispatchTime { self + n }
}
#endif

extension HTTPURLResponse {
    /// URLResponse's own initializer, which HTTPURLResponse inherits on iOS: a response of status 200, with these headers.
    public static func _plain(url: URL, mimeType: String?, expectedContentLength length: Int, textEncodingName name: String?) -> HTTPURLResponse {
        var fields = ["Content-Length": "\(length)"]; if let mimeType { fields["Content-Type"] = mimeType + (name.map { "; charset=\($0)" } ?? "") }
        return HTTPURLResponse(url: url, statusCode: 200, httpVersion: nil, headerFields: fields)!
    }
}

// MARK: - A file's bytes and lines

extension FileHandle {
    /// What is in the file from where it is read, a byte at a time.
    public struct AsyncBytes: AsyncSequence, Sendable {
        public typealias Element = UInt8
        let handle: FileHandle
        public struct AsyncIterator: AsyncIteratorProtocol {
            let handle: FileHandle
            var held: [UInt8] = [], at = 0
            public mutating func next() async throws -> UInt8? {
                if at == held.count { held = [UInt8](try handle.read(upToCount: 1 << 14) ?? Data()); at = 0 }
                guard at < held.count else { return nil }
                at += 1; return held[at - 1]
            }
        }
        public func makeAsyncIterator() -> AsyncIterator { AsyncIterator(handle: handle) }
    }
    public var bytes: AsyncBytes { AsyncBytes(handle: self) }
}
/// Bytes as the lines of a text: ended by a line feed, a carriage return or both; an empty one is left out, as Foundation does.
public struct AsyncLineSequence<Base: AsyncSequence>: AsyncSequence where Base.Element == UInt8 {
    public typealias Element = String
    let base: Base
    public struct AsyncIterator: AsyncIteratorProtocol {
        var bytes: Base.AsyncIterator
        public mutating func next() async throws -> String? {
            var line: [UInt8] = []
            while let byte = try await bytes.next() {
                if byte == 0x0A || byte == 0x0D { if line.isEmpty { continue }; return String(decoding: line, as: UTF8.self) }
                line.append(byte)
            }
            return line.isEmpty ? nil : String(decoding: line, as: UTF8.self)
        }
    }
    public func makeAsyncIterator() -> AsyncIterator { AsyncIterator(bytes: base.makeAsyncIterator()) }
}
extension AsyncLineSequence: Sendable where Base: Sendable {}
extension AsyncSequence where Element == UInt8 { public var lines: AsyncLineSequence<Self> { AsyncLineSequence(base: self) } }

// MARK: - Darwin

#if !os(WASI)
public let CTL_KERN: Int32 = 1, CTL_VM: Int32 = 2, CTL_NET: Int32 = 4, CTL_HW: Int32 = 6
public let KERN_OSTYPE: Int32 = 1, KERN_OSRELEASE: Int32 = 2, KERN_VERSION: Int32 = 4, KERN_PROC: Int32 = 14, KERN_BOOTTIME: Int32 = 21, KERN_OSVERSION: Int32 = 65
public let KERN_PROC_ALL: Int32 = 0, KERN_PROC_PID: Int32 = 1, HW_MACHINE: Int32 = 1, HW_MODEL: Int32 = 2, HW_NCPU: Int32 = 3, HW_MEMSIZE: Int32 = 24
/// Set for a process with a debugger, which this one never says it has.
public let P_TRACED: Int32 = 0x0000_0800
public struct extern_proc { public var p_flag: Int32 = 0, p_pid: pid_t = 0, p_starttime = timeval(); public init() {} }
public struct kinfo_proc { public var kp_proc = extern_proc(); public init() {} }
/// The machine is a simulator's (`arm64`), when it was started is what the system says; the rest is nought.
@discardableResult public func sysctl(_ name: UnsafeMutablePointer<Int32>!, _ count: UInt32, _ old: UnsafeMutableRawPointer!, _ oldSize: UnsafeMutablePointer<Int>!, _ new: UnsafeMutableRawPointer!, _ newSize: Int) -> Int32 {
    func give(_ text: String) {
        let bytes = Array(text.utf8CString), room = oldSize?.pointee ?? 0
        if let old { bytes.prefix(room).withUnsafeBytes { old.copyMemory(from: $0.baseAddress!, byteCount: $0.count) } }
        oldSize?.pointee = old == nil ? bytes.count : min(room, bytes.count)
    }
    switch (name[0], count > 1 ? name[1] : 0) {
    case (CTL_HW, HW_MACHINE), (CTL_HW, HW_MODEL): give("arm64")
    case (CTL_KERN, KERN_OSTYPE): give("Darwin")
    case (CTL_KERN, KERN_BOOTTIME):
        if let old, let room = oldSize?.pointee, room >= MemoryLayout<timeval>.size {
            var up = timespec(); clock_gettime(CLOCK_MONOTONIC, &up)
            old.storeBytes(of: timeval(tv_sec: time(nil) - up.tv_sec, tv_usec: 0), as: timeval.self)
        }
        oldSize?.pointee = MemoryLayout<timeval>.size
    case (CTL_HW, HW_NCPU): old?.storeBytes(of: Int32(ProcessInfo.processInfo.processorCount), as: Int32.self); oldSize?.pointee = 4
    default: if let old, let room = oldSize?.pointee { memset(old, 0, room) }
    }
    return 0
}
public struct Dl_info { public var dli_fname: UnsafePointer<CChar>!, dli_fbase: UnsafeMutableRawPointer!, dli_sname: UnsafePointer<CChar>!, dli_saddr: UnsafeMutableRawPointer!; public init() {} }
@_silgen_name("dladdr") public func dladdr(_ address: UnsafeRawPointer!, _ info: UnsafeMutablePointer<Dl_info>!) -> Int32
#endif

public func CFSwapInt16HostToBig(_ x: UInt16) -> UInt16 { x.bigEndian }
public func CFSwapInt32HostToBig(_ x: UInt32) -> UInt32 { x.bigEndian }
public func CFSwapInt64HostToBig(_ x: UInt64) -> UInt64 { x.bigEndian }
public func CFSwapInt16BigToHost(_ x: UInt16) -> UInt16 { UInt16(bigEndian: x) }
public func CFSwapInt32BigToHost(_ x: UInt32) -> UInt32 { UInt32(bigEndian: x) }
public func CFSwapInt64BigToHost(_ x: UInt64) -> UInt64 { UInt64(bigEndian: x) }

private let atoms = NSLock()
private func add<T: FixedWidthInteger>(_ n: T, _ to: UnsafeMutablePointer<T>!) -> T { atoms.lock(); defer { atoms.unlock() }; to.pointee &+= n; return to.pointee }
@discardableResult public func OSAtomicIncrement32(_ value: UnsafeMutablePointer<Int32>!) -> Int32 { add(1, value) }
@discardableResult public func OSAtomicDecrement32(_ value: UnsafeMutablePointer<Int32>!) -> Int32 { add(-1, value) }
@discardableResult public func OSAtomicIncrement64(_ value: UnsafeMutablePointer<Int64>!) -> Int64 { add(1, value) }
@discardableResult public func OSAtomicDecrement64(_ value: UnsafeMutablePointer<Int64>!) -> Int64 { add(-1, value) }
@discardableResult public func OSAtomicAdd32(_ n: Int32, _ value: UnsafeMutablePointer<Int32>!) -> Int32 { add(n, value) }
@discardableResult public func OSAtomicAdd64(_ n: Int64, _ value: UnsafeMutablePointer<Int64>!) -> Int64 { add(n, value) }

/// An object's class by name, kept for good: what is asked for once is asked for again.
private nonisolated(unsafe) var classNames: [String: UnsafePointer<CChar>] = [:]
public func object_getClassName(_ object: Any?) -> UnsafePointer<CChar> {
    let name = object.map { String(describing: type(of: $0)) } ?? "nil"
    atoms.lock(); defer { atoms.unlock() }
    if let kept = classNames[name] { return kept }
    let made = UnsafePointer(strdup(name)!); classNames[name] = made; return made
}

/// A Core Foundation string's text, where the compiler does not know the one for the other (`CGColorSpace.sRGB as String`).
public func _text(_ string: CoreFoundation.CFString) -> String {
    let length = CFStringGetLength(string); var units = [UniChar](repeating: 0, count: length)
    CFStringGetCharacters(string, CFRange(location: 0, length: length), &units)
    return String(decoding: units, as: UTF16.self)
}

// MARK: - Core Foundation's data, which is NSData here

public func CFDataGetBytePtr(_ data: CFData?) -> UnsafePointer<UInt8>? { data?.bytes.assumingMemoryBound(to: UInt8.self) }
public func CFDataGetLength(_ data: CFData?) -> Int { data?.length ?? 0 }

// MARK: - What Objective-C's bridge does unasked

public func _numbers(_ v: [NSNumber]) -> [NSNumber] { v }
public func _numbers(_ v: [Int]) -> [NSNumber] { v.map { NSNumber(value: $0) } }
public func _numbers(_ v: [Double]) -> [NSNumber] { v.map { NSNumber(value: $0) } }
public func _numbers(_ v: [Float]) -> [NSNumber] { v.map { NSNumber(value: $0) } }
public func _numbers(_ v: [CGFloat]) -> [NSNumber] { v.map { NSNumber(value: Double($0)) } }
public func _numbers(_ v: [Bool]) -> [NSNumber] { v.map { NSNumber(value: $0) } }
public func _optional<T>(_ value: T?) -> T? { value }
/// `Self` in an extension of an Objective-C class.
public func _made<T>(_ object: Any?) -> T? { object as? T }

extension CocoaError.Code { /// Core Data's, of its store.
    public static var sqlite: CocoaError.Code { CocoaError.Code(rawValue: 134180) } }
extension UUID {
    /// (NSUUID's initializer takes none as well.)
    public init(uuidBytes bytes: UnsafePointer<UInt8>?) { self = bytes.map { $0.withMemoryRebound(to: uuid_t.self, capacity: 1) { UUID(uuid: $0.pointee) } } ?? UUID() }
}
public func CFArrayGetCount(_ array: NSArray?) -> Int { array?.count ?? 0 }

extension CGFloat {
    public init(truncating number: NSNumber) { self.init(number.doubleValue) }
    public init?(exactly number: NSNumber) { self.init(number.doubleValue) }
}
extension Formatter {
    /// A number's or a date's formatter by its own reading; no other says how it reads.
    public func _motuObjectValue(_ object: UnsafeMutablePointer<AnyObject?>?, for text: String, errorDescription error: Any?) -> Bool {
        let value: AnyObject? = (self as? NumberFormatter)?.number(from: text) ?? (self as? DateFormatter)?.date(from: text).map { NSDate(timeIntervalSinceReferenceDate: $0.timeIntervalSinceReferenceDate) }
        object?.pointee = value; return value != nil
    }
}

extension NSMutableDictionary {
    /// Written by a key that is copied, as in Objective-C.
    public subscript(key: any NSCopying) -> Any? { get { object(forKey: key) } set { if let newValue { setObject(newValue, forKey: key as! NSObject) } else { removeObject(forKey: key) } } }
}
