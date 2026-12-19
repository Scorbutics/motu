// What every generated Apple stub stands on (docs/proposals/ios-apple-stubs.md): the answers a stub gives
// when nothing more is known. motu's code (MIT); none of Apple's.
//
// A generated stub (oracle/stubs/generate.mjs) declares what apps reach, and its bodies only ask this
// module: a value is a type's empty one (0, "", nil, [], false, a default object); a property set on
// an object keeps its value on that object; a static property keeps it for the process. What an app's
// behaviour depends on (an authorization, a player, a location) is a KNOB, wired by hand beside the
// generated file, never an answer invented here.
import Foundation

/// A generated class: how a default one is made (its `init()`), since a class's own initializer cannot
/// be required of its subclasses, which apps write.
public protocol _StubMakeable {
    static func _stubMake() -> Any
}

/// A type whose empty value is not one of the stdlib's shapes (numbers, collections, optionals,
/// raw-value types, case lists).
public protocol StubDefault {
    static var stubDefault: Self { get }
}

extension Bool: StubDefault { public static var stubDefault: Bool { false } }
extension Dictionary: StubDefault { public static var stubDefault: Self { [:] } }
extension Set: StubDefault { public static var stubDefault: Self { [] } }
extension CGRect: StubDefault { public static var stubDefault: CGRect { .zero } }
extension CGSize: StubDefault { public static var stubDefault: CGSize { .zero } }
extension CGPoint: StubDefault { public static var stubDefault: CGPoint { .zero } }
extension Date: StubDefault { public static var stubDefault: Date { Date(timeIntervalSinceReferenceDate: 0) } }
extension UUID: StubDefault { public static var stubDefault: UUID { UUID(uuid: (0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)) } }
extension Locale: StubDefault { public static var stubDefault: Locale { Locale(identifier: "en_US") } }

public enum Stub {
    /// The empty value of `T`; a symbol whose type has none stops the app, saying which.
    public static func value<T>(_ symbol: String) -> T {
        if let value: T = empty() { return value }
        unanswered(symbol)
    }

    /// What a framework's Behaviour answered, when it answered with a `T`; else the empty value.
    public static func answer<T>(_ answered: Any?, _ symbol: String) -> T {
        if let answered = answered as? T { return answered }
        return value(symbol)
    }

    public static func unanswered(_ symbol: String) -> Never {
        fatalError("\(symbol): the Linux stub has no answer for this (docs/proposals/ios-apple-stubs.md)")
    }

    /// The values static properties were set to.
    public static let statics = StubValues()

    /// T's empty value, if it has one.
    public static func empty<T>(_ type: T.Type = T.self) -> T? {
        if let t = T.self as? any ExpressibleByNilLiteral.Type { return t.init(nilLiteral: ()) as? T }
        if let t = T.self as? any StubDefault.Type { return t.stubDefault as? T }
        if let t = T.self as? any _StubMakeable.Type { return t._stubMake() as? T }
        if let t = T.self as? any AdditiveArithmetic.Type { return zero(t) as? T }
        if let t = T.self as? any RangeReplaceableCollection.Type { return t.init() as? T }
        if let t = T.self as? any RawRepresentable.Type, let value = raw(t) as? T { return value }
        if let t = T.self as? any CaseIterable.Type { return first(t) as? T }
        return nil
    }

    private static func zero<N: AdditiveArithmetic>(_: N.Type) -> Any { N.zero }
    private static func raw<R: RawRepresentable>(_: R.Type) -> Any? { empty(R.RawValue.self).flatMap(R.init(rawValue:)) }
    private static func first<C: CaseIterable>(_: C.Type) -> Any? { C.allCases.first }
}

/// Values set on one object (or, `Stub.statics`, on its types), by the property's id.
public final class StubValues: @unchecked Sendable {
    private let lock = NSLock()
    private var values: [String: Any] = [:]

    public init() {}

    /// The value set, else what Behaviour answers, else the empty value. An empty value that is an
    /// object is kept: asked again, the property gives the same object (`GKLocalPlayer.local`).
    public func get<T>(_ key: String, _ symbol: String, _ answered: Any? = nil) -> T {
        lock.lock(); let stored = values[key]; lock.unlock()
        // Unwrapped before the cast: `nil as? T` succeeds when T is optional, which would answer nil for
        // every optional property before Behaviour was asked. A nil the app set is stored as a value.
        if let stored, let value = stored as? T { return value }
        if let answered, let value = answered as? T { return value }
        let made: T = Stub.value(symbol)
        if type(of: made as Any) is AnyClass { set(key, made) }
        return made
    }

    public func set<T>(_ key: String, _ value: T) {
        lock.lock(); values[key] = value; lock.unlock()
    }

    /// Nothing set any more.
    public func reset() {
        lock.lock(); values = [:]; lock.unlock()
    }

    /// What was set for the key, nothing made up.
    public func stored(_ key: String) -> Any? {
        lock.lock(); defer { lock.unlock() }
        return values[key]
    }
}
