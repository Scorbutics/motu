// What Foundation brings on iOS from the Objective-C runtime, os and libdispatch, for code with no such
// runtime under it: associated objects kept aside, the unfair lock, the pool that drains nothing.
import Foundation
#if canImport(FoundationNetworking)
import FoundationNetworking
#endif
import Synchronization

public typealias NSInteger = Int
public typealias NSUInteger = UInt

/// Swift's references are counted: there is no pool to drain.
public func autoreleasepool<Result>(invoking body: () throws -> Result) rethrows -> Result { try body() }

public enum objc_AssociationPolicy: UInt, Sendable { case OBJC_ASSOCIATION_ASSIGN = 0, OBJC_ASSOCIATION_RETAIN_NONATOMIC = 1, OBJC_ASSOCIATION_COPY_NONATOMIC = 3, OBJC_ASSOCIATION_RETAIN = 0x301, OBJC_ASSOCIATION_COPY = 0x303 }

/// Values hung on objects, by object and key; they go when their object does (found at the next sweep).
private final class Associations: @unchecked Sendable {
    private final class Entry { weak var owner: AnyObject?; var values: [UnsafeRawPointer: Any] = [:]; init(_ owner: AnyObject) { self.owner = owner } }
    static let shared = Associations()
    private let lock = NSRecursiveLock()
    private var entries: [ObjectIdentifier: Entry] = [:]
    private var sweepAt = 256

    subscript(object: AnyObject, key: UnsafeRawPointer) -> Any? {
        get { lock.lock(); defer { lock.unlock() }
            // An object made where one that is gone was: not its values.
            guard let e = entries[ObjectIdentifier(object)], e.owner === object else { return nil }
            return e.values[key] }
        set { lock.lock(); var gone: [Any] = []; defer { lock.unlock(); gone.removeAll() }
            let id = ObjectIdentifier(object)
            if let e = entries[id], e.owner !== object { gone.append(e); entries[id] = nil }
            let e = entries[id] ?? Entry(object); entries[id] = e
            if let old = e.values[key] { gone.append(old) }
            e.values[key] = newValue
            if entries.count > sweepAt { let dead = entries.filter { $0.value.owner == nil }; gone.append(dead); dead.keys.forEach { entries[$0] = nil }; sweepAt = max(256, entries.count * 2) } }
    }
}
public func objc_getAssociatedObject(_ object: Any, _ key: UnsafeRawPointer) -> Any? { Associations.shared[object as AnyObject, key] }
public func objc_setAssociatedObject(_ object: Any, _ key: UnsafeRawPointer, _ value: Any?, _ policy: objc_AssociationPolicy) { Associations.shared[object as AnyObject, key] = value }
public func objc_sync_enter(_ object: Any) -> Int32 { monitor(object).lock(); return 0 }
public func objc_sync_exit(_ object: Any) -> Int32 { monitor(object).unlock(); return 0 }
private let monitors = NSLock()
nonisolated(unsafe) private let monitorKey = UnsafeRawPointer(UnsafeMutablePointer<UInt8>.allocate(capacity: 1))
private func monitor(_ object: Any) -> NSRecursiveLock {
    monitors.lock(); defer { monitors.unlock() }
    if let l = objc_getAssociatedObject(object, monitorKey) as? NSRecursiveLock { return l }
    let l = NSRecursiveLock(); objc_setAssociatedObject(object, monitorKey, l, .OBJC_ASSOCIATION_RETAIN); return l
}

public struct os_unfair_lock_s: Sendable { public var _os_unfair_lock_opaque: UInt32; public init() { _os_unfair_lock_opaque = 0 }; public init(_os_unfair_lock_opaque: UInt32) { self._os_unfair_lock_opaque = _os_unfair_lock_opaque } }
public typealias os_unfair_lock = os_unfair_lock_s
public typealias os_unfair_lock_t = UnsafeMutablePointer<os_unfair_lock_s>
public func os_unfair_lock_trylock(_ lock: os_unfair_lock_t) -> Bool { UnsafeMutableRawPointer(lock).assumingMemoryBound(to: Atomic<UInt32>.self).pointee.compareExchange(expected: 0, desired: 1, ordering: .acquiring).exchanged }
public func os_unfair_lock_lock(_ lock: os_unfair_lock_t) { while !os_unfair_lock_trylock(lock) { sched_yield() } }
public func os_unfair_lock_unlock(_ lock: os_unfair_lock_t) { UnsafeMutableRawPointer(lock).assumingMemoryBound(to: Atomic<UInt32>.self).pointee.store(0, ordering: .releasing) }

public protocol NSDiscardableContent: AnyObject {
    func beginContentAccess() -> Bool
    func endContentAccess()
    func discardContentIfPossible()
    func isContentDiscarded() -> Bool
}

extension ProcessInfo {
    public var isiOSAppOnMac: Bool { false }
    public var isMacCatalystApp: Bool { false }
}

// MARK: - Key-value observing by name

public struct NSKeyValueChangeKey: RawRepresentable, Hashable, Sendable {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }
    public static let kindKey = Self(rawValue: "kind"), newKey = Self(rawValue: "new"), oldKey = Self(rawValue: "old"), indexesKey = Self(rawValue: "indexes"), notificationIsPriorKey = Self(rawValue: "notificationIsPrior")
}
public struct NSKeyValueObservingOptions: OptionSet, Sendable {
    public let rawValue: UInt
    public init(rawValue: UInt) { self.rawValue = rawValue }
    public static let new = Self(rawValue: 1), old = Self(rawValue: 2), initial = Self(rawValue: 4), prior = Self(rawValue: 8)
}
/// An object whose class declares `observeValue(forKeyPath:of:change:context:)`: the source says so on Linux
/// (oracle/apps/sources.mjs), where nothing finds a method by name.
/// Of no actor, as NSObject's own method is: a class that adopts it is not one of the main actor's for that.
@preconcurrency public protocol KeyPathObserving: NSObject {
    func observeValue(forKeyPath keyPath: String?, of object: Any?, change: [NSKeyValueChangeKey: Any]?, context: UnsafeMutableRawPointer?)
}
/// Who observes what, by a property's name. Only what a stub says has changed is told (a view's frame and
/// bounds): any other property changes unobserved.
public enum KeyPathObservers {
    private struct Entry { weak var observer: NSObject?; var key: String; var options: NSKeyValueObservingOptions; var context: UnsafeMutableRawPointer? }
    nonisolated(unsafe) private static var entries: [ObjectIdentifier: [Entry]] = [:]
    nonisolated(unsafe) private static var typed: [ObjectIdentifier: [ObjectIdentifier: () -> Void]] = [:]
    private static let lock = NSLock()
    static func watch(_ object: NSObject, by observation: NSKeyValueObservation, _ told: @escaping () -> Void) { lock.withLock { typed[ObjectIdentifier(object), default: [:]][ObjectIdentifier(observation)] = told } }
    static func unwatch(_ object: ObjectIdentifier, by observation: ObjectIdentifier) {
        lock.withLock { typed[object]?[observation] = nil; if typed[object]?.isEmpty == true { typed[object] = nil } }
    }
    static func add(_ observer: NSObject, to object: NSObject, _ key: String, _ options: NSKeyValueObservingOptions, _ context: UnsafeMutableRawPointer?) {
        lock.withLock { entries[ObjectIdentifier(object), default: []].append(Entry(observer: observer, key: key, options: options, context: context)) }
        guard let store = object as? UserDefaults else { return }
        settings.withLock { if !$0.contains(where: { $0.store === store && $0.key == key }) { $0.append(Setting(store: store, key: key)) } }
        // Told at once, when it asks.
        guard options.contains(.initial), let observer = observer as? any KeyPathObserving else { return }
        observer.observeValue(forKeyPath: key, of: object, change: [.kindKey: NSKeyValueChange.setting.rawValue, .newKey: store.object(forKey: key) ?? NSNull()], context: context)
    }

    // A setting: Foundation tells of none it stores, so the renderer asks, after what the app has just done, whether one that is
    // observed is another (LifeProgress' Defaults, motu's run 52295524309: its first page goes once a setting says so).
    private struct Setting {
        weak var store: UserDefaults?
        var key: String, last: NSObject?
        init(store: UserDefaults, key: String) { (self.store, self.key) = (store, key); last = store.object(forKey: key) as? NSObject }
    }
    private static let settings = Mutex<[Setting]>([])
    /// Tells of the observed settings that changed since it last did. Whether any had.
    @MainActor @discardableResult public static func tellSettings() -> Bool {
        let changed = settings.withLock { settings in
            settings.removeAll { $0.store == nil }
            return settings.indices.compactMap { i -> (UserDefaults, String, Any)? in
                guard let store = settings[i].store else { return nil }
                let now = store.object(forKey: settings[i].key), object = now as? NSObject
                if object == settings[i].last { return nil }
                settings[i].last = object
                return (store, settings[i].key, now ?? NSNull())
            }
        }
        for (store, key, value) in changed { Self.changed(store, key, to: value) }
        return !changed.isEmpty
    }
    static func remove(_ observer: NSObject, from object: NSObject, _ key: String) {
        lock.withLock {
            entries[ObjectIdentifier(object)]?.removeAll { $0.key == key && ($0.observer === observer || $0.observer == nil) }
            if entries[ObjectIdentifier(object)]?.isEmpty == true { entries[ObjectIdentifier(object)] = nil }
        }
    }
    @MainActor public static func changed(_ object: NSObject, _ key: String, to value: Any) {
        for entry in lock.withLock({ entries[ObjectIdentifier(object)] ?? [] }) where entry.key == key {
            guard let observer = entry.observer as? any KeyPathObserving else { continue }
            let kind = NSKeyValueChange.setting.rawValue
            // Asked to be told before too: at the same time here, the value being already there.
            if entry.options.contains(.prior) { observer.observeValue(forKeyPath: key, of: object, change: [.kindKey: kind, .notificationIsPriorKey: true], context: entry.context) }
            observer.observeValue(forKeyPath: key, of: object, change: [.kindKey: kind, .newKey: value], context: entry.context)
        }
        for told in lock.withLock({ typed[ObjectIdentifier(object)].map { Array($0.values) } ?? [] }) { told() }
    }
}
extension NSObject {
    public func addObserver(_ observer: NSObject, forKeyPath keyPath: String, options: NSKeyValueObservingOptions = [], context: UnsafeMutableRawPointer?) { KeyPathObservers.add(observer, to: self, keyPath, options, context) }
    public func removeObserver(_ observer: NSObject, forKeyPath keyPath: String) { KeyPathObservers.remove(observer, from: self, keyPath) }
    public func removeObserver(_ observer: NSObject, forKeyPath keyPath: String, context: UnsafeMutableRawPointer?) { KeyPathObservers.remove(observer, from: self, keyPath) }
}

public enum NSKeyValueChange: UInt, Sendable { case setting = 1, insertion, removal, replacement }
public struct NSKeyValueObservedChange<Value> {
    public typealias Kind = NSKeyValueChange
    public let kind: Kind, newValue: Value?, oldValue: Value?, indexes: IndexSet?, isPrior: Bool
}
/// One property's observation, until it is invalidated or let go.
public final class NSKeyValueObservation: NSObject, @unchecked Sendable {
    fileprivate var object: ObjectIdentifier?
    public func invalidate() { if let object { KeyPathObservers.unwatch(object, by: ObjectIdentifier(self)) }; object = nil }
    deinit { invalidate() }
}
public protocol _KeyValueCodingAndObserving {}
extension NSObject: _KeyValueCodingAndObserving {}
extension _KeyValueCodingAndObserving where Self: NSObject {
    /// Told when what is observed says it changed (KeyPathObservers) and the value there differs from the last.
    public func observe<Value>(_ keyPath: KeyPath<Self, Value>, options: NSKeyValueObservingOptions = [], changeHandler: @escaping (Self, NSKeyValueObservedChange<Value>) -> Void) -> NSKeyValueObservation {
        let observation = NSKeyValueObservation()
        observation.object = ObjectIdentifier(self)
        var last = self[keyPath: keyPath]
        KeyPathObservers.watch(self, by: observation) { [weak self] in
            guard let self else { return }
            let value = self[keyPath: keyPath], old = last
            if let a = value as? any Equatable, same(a, old) { return }
            last = value
            changeHandler(self, NSKeyValueObservedChange(kind: .setting, newValue: options.contains(.new) ? value : nil, oldValue: options.contains(.old) ? old : nil, indexes: nil, isPrior: false))
        }
        if options.contains(.initial) { changeHandler(self, NSKeyValueObservedChange(kind: .setting, newValue: options.contains(.new) ? last : nil, oldValue: nil, indexes: nil, isPrior: false)) }
        return observation
    }
}
private func same<T: Equatable>(_ a: T, _ b: Any) -> Bool { (b as? T) == a }

// MARK: - What code asks of the runtime, libc and Foundation by Apple's names

public typealias dispatch_queue_t = DispatchQueue
extension NSObject {
    /// Nothing is found by name: what a class is asked for this way, it does not have.
    public class func responds(to selector: Selector!) -> Bool { false }
    public class func perform(_ selector: Selector!) -> Unmanaged<AnyObject>! { nil }
    public class func perform(_ selector: Selector!, with object: Any!) -> Unmanaged<AnyObject>! { nil }
}
extension sockaddr {
    /// BSD's length of an address, which Linux does not keep.
    public var sa_len: UInt8 { get { UInt8(MemoryLayout<sockaddr>.size) } set {} }
}
/// No name is known: what asks reads an empty answer.
@discardableResult public func sysctlbyname(_ name: UnsafePointer<CChar>!, _ old: UnsafeMutableRawPointer!, _ oldSize: UnsafeMutablePointer<Int>!, _ new: UnsafeMutableRawPointer!, _ newSize: Int) -> Int32 { oldSize?.pointee = 1; old?.storeBytes(of: 0, as: CChar.self); return 0 }

public let NSURLAuthenticationMethodServerTrust = "NSURLAuthenticationMethodServerTrust"
/// A server's certificate chain, already judged by the system that made the connection.
public final class SecTrust: NSObject, @unchecked Sendable {}
extension URLProtectionSpace { public var motuServerTrust: SecTrust? { nil } }
extension URLCredential { public convenience init(trust: SecTrust) { self.init(user: "", password: "", persistence: .none) } }
extension URLError {
    public enum NetworkUnavailableReason: Int, Sendable { case cellular = 0, expensive = 1, constrained = 2 }
    public var networkUnavailableReason: NetworkUnavailableReason? { nil }
}
extension URLRequest {
    /// The one network there is, neither metered nor in Low Data Mode: always allowed.
    public var allowsConstrainedNetworkAccess: Bool { get { true } set {} }
    public var allowsExpensiveNetworkAccess: Bool { get { true } set {} }
}
extension URLSessionConfiguration {
    public var allowsConstrainedNetworkAccess: Bool { get { true } set {} }
    public var allowsExpensiveNetworkAccess: Bool { get { true } set {} }
    public var waitsForConnectivity: Bool { get { false } set {} }
}
public func CFDataCreateMutable(_ allocator: Any?, _ capacity: Int) -> NSMutableData! { NSMutableData() }
/// A path of a file, as POSIX writes them: the only style there is on iOS.
public enum CFURLPathStyle: Int, Sendable { case cfurlposixPathStyle = 0, cfurlhfsPathStyle, cfurlWindowsPathStyle }
public func CFURLCreateWithFileSystemPath(_ allocator: Any?, _ path: NSString?, _ style: CFURLPathStyle, _ isDirectory: Bool) -> NSURL! {
    path.map { NSURL(fileURLWithPath: $0._bridgeToSwift(), isDirectory: isDirectory) }
}
public func CFURLCreateWithString(_ allocator: Any?, _ string: NSString?, _ base: NSURL?) -> NSURL! { string.flatMap { NSURL(string: $0._bridgeToSwift()) } }
