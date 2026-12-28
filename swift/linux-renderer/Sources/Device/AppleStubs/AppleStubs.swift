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
/// An enum, whose empty value is its first case: a guess, which is said once (`Stub.value`). An app that asks for a button's
/// corner style reads on, where it stopped before.
public protocol StubFirstCase: StubDefault {}

extension Bool: StubDefault { public static var stubDefault: Bool { false } }
extension Dictionary: StubDefault { public static var stubDefault: Self { [:] } }
extension Set: StubDefault { public static var stubDefault: Self { [] } }
extension CGRect: StubDefault { public static var stubDefault: CGRect { .zero } }
extension CGSize: StubDefault { public static var stubDefault: CGSize { .zero } }
extension CGPoint: StubDefault { public static var stubDefault: CGPoint { .zero } }
extension Date: StubDefault { public static var stubDefault: Date { Date(timeIntervalSinceReferenceDate: 0) } }
extension UUID: StubDefault { public static var stubDefault: UUID { UUID(uuid: (0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0)) } }
extension Locale: StubDefault { public static var stubDefault: Locale { Locale(identifier: "en_US") } }

extension DateComponents: StubDefault { public static var stubDefault: DateComponents { DateComponents() } }
extension Calendar: StubDefault { public static var stubDefault: Calendar { .current } }
extension TimeZone: StubDefault { public static var stubDefault: TimeZone { .current } }
extension IndexPath: StubDefault { public static var stubDefault: IndexPath { IndexPath() } }
extension IndexSet: StubDefault { public static var stubDefault: IndexSet { IndexSet() } }
extension CharacterSet: StubDefault { public static var stubDefault: CharacterSet { CharacterSet() } }
extension NSRange: StubDefault { public static var stubDefault: NSRange { NSRange(location: NSNotFound, length: 0) } }

public enum Stub {
    /// A class's instance, made on whichever thread asks for it: many of Apple's classes belong to no actor, and an app
    /// may ask for their shared one from a queue of its own, which `MainActor.assumeIsolated` would stop.
    public static func made<T>(_ make: @MainActor () -> T) -> T {
        withoutActuallyEscaping(make) { unsafeBitCast($0, to: (() -> T).self)() }
    }

    /// The empty value of `T`; a symbol whose type has none stops the app, saying which.
    public static func value<T>(_ symbol: String) -> T {
        if let name: T = constant(symbol) { return name }
        if let value: T = empty() { if T.self is any StubFirstCase.Type { guessed(symbol, value) }; return value }
        unanswered(symbol)
    }

    /// A framework's text constant, a key as a rule (`AVVideoCodecKey`): its own name, so that two are never equal. Of no
    /// letters, two in one dictionary stopped the app.
    private static func constant<T>(_ symbol: String) -> T? {
        guard T.self == String.self || T.self == NSString.self else { return nil }
        let parts = symbol.split(separator: ".")
        guard parts.count == 2, !symbol.contains("(") else { return nil }
        return T.self == String.self ? String(parts[1]) as? T : NSString(string: String(parts[1])) as? T
    }

    /// The same for a type's constant that is a text underneath: a notification's name, a media type.
    fileprivate static func constant<T>(of key: String) -> T? {
        func named<R: RawRepresentable>(_: R.Type) -> Any? { (key as? R.RawValue).flatMap(R.init(rawValue:)) }
        return (T.self as? any RawRepresentable.Type).flatMap { named($0) as? T }
    }

    /// What a framework's Behaviour answered, when it answered with a `T`; else the empty value.
    public static func answer<T>(_ answered: Any?, _ symbol: String) -> T {
        if let answered = answered as? T { return answered }
        return value(symbol)
    }

    /// The same for what may fail: Behaviour may answer with the error, and what has no answer and no empty value throws
    /// instead of stopping the app, which must be ready for it on a device too.
    public static func attempt<T>(_ answered: Any?, _ symbol: String) throws -> T {
        if let answered = answered as? T { return answered }
        if let error = answered as? any Error { throw error }
        if let value: T = empty() { if T.self is any StubFirstCase.Type { guessed(symbol, value) }; return value }
        FileHandle.standardError.write(Data("\(symbol): the Linux stub has no answer for this; it throws\n".utf8))
        throw CocoaError(.featureUnsupported)
    }

    /// Whether a stub type's two values are equal: what its framework's Behaviour answered, else the same
    /// object, or the same case or fields, each equal in turn.
    public static func equal(_ answered: Any?, _ values: [Any]) -> Bool {
        if let answered = answered as? Bool { return answered }
        return values.count == 2 && same(values[0], values[1])
    }

    private static func same(_ a: Any, _ b: Any) -> Bool {
        func bytes<T>(_ a: T) -> Bool {
            guard let b = b as? T else { return false }
            return withUnsafeBytes(of: a) { a in withUnsafeBytes(of: b) { a.elementsEqual($0) } }
        }
        guard type(of: a) == type(of: b) else { return false }
        let (x, y) = (Mirror(reflecting: a), Mirror(reflecting: b))
        if x.displayStyle == .class { return (a as AnyObject) === (b as AnyObject) }
        let (xs, ys) = (Array(x.children), Array(y.children))
        guard xs.count == ys.count else { return false }
        // Nothing inside: an enum's plain case, or an empty struct.
        if xs.isEmpty { return _openExistential(a, do: bytes) }
        return zip(xs, ys).allSatisfy { p, q in
            guard p.label == q.label, type(of: p.value) == type(of: q.value) else { return false }
            guard let value = p.value as? any Equatable else { return same(p.value, q.value) }
            func field<E: Equatable>(_ v: E) -> Bool { (q.value as? E) == v }
            return field(value)
        }
    }

    private static let guesses = Guesses()
    private final class Guesses: @unchecked Sendable { let lock = NSLock(); var said: Set<String> = [] }
    private static func guessed(_ symbol: String, _ value: Any) {
        guard guesses.lock.withLock({ guesses.said.insert(symbol).inserted }) else { return }
        FileHandle.standardError.write(Data("\(symbol): the Linux stub has no answer for this; .\(value) is a guess\n".utf8))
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
        // Foundation's classes: a search that finds nothing (EventKit's, Contacts'), a text of no letters.
        if T.self == NSPredicate.self { return NSPredicate(value: false) as? T }
        if T.self == NSAttributedString.self { return NSAttributedString(string: "") as? T }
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
        if self === Stub.statics, let name: T = Stub.constant(of: key) { return name }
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
