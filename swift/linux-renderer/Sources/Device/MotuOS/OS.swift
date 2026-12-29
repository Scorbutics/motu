// The unified log's face (`import os`, `import OSLog`): what an app logs goes to standard error, with
// its subsystem and category. Privacy is kept as on a device: a dynamic string is private unless said
// otherwise, a number is public.
@_exported import Foundation

public struct OSLogPrivacy: Sendable {
    public struct Mask: Sendable { public static let hash = Mask(), none = Mask() }
    let shown: Bool?
    public static let `auto` = OSLogPrivacy(shown: nil), `public` = OSLogPrivacy(shown: true), `private` = OSLogPrivacy(shown: false), sensitive = OSLogPrivacy(shown: false)
    public static func `private`(mask: Mask) -> OSLogPrivacy { .private }
    public static func `auto`(mask: Mask) -> OSLogPrivacy { .auto }
    public static func sensitive(mask: Mask) -> OSLogPrivacy { .sensitive }
}

public struct OSLogFloatFormatting: Sendable {
    let text: String
    public static var fixed: Self { fixed() }
    public static func fixed(precision: @autoclosure () -> Int = 6, explicitPositiveSign: Bool = false, uppercase: Bool = false) -> Self { Self(text: "%\(explicitPositiveSign ? "+" : "").\(precision())f") }
    public static var exponential: Self { Self(text: "%e") }
    public static func exponential(precision: @autoclosure () -> Int) -> Self { Self(text: "%.\(precision())e") }
    public static var hybrid: Self { Self(text: "%g") }
}
public struct OSLogIntegerFormatting: Sendable {
    let radix: Int, prefix: String
    public static var decimal: Self { Self(radix: 10, prefix: "") }
    public static func decimal(explicitPositiveSign: Bool = false, minDigits: @autoclosure () -> Int = 1) -> Self { .decimal }
    public static var hex: Self { Self(radix: 16, prefix: "") }
    public static func hex(explicitPositiveSign: Bool = false, includePrefix: Bool = false, uppercase: Bool = false, minDigits: @autoclosure () -> Int = 1) -> Self { Self(radix: 16, prefix: includePrefix ? "0x" : "") }
    public static var octal: Self { Self(radix: 8, prefix: "") }
}
public enum OSLogBoolFormat: Sendable { case truth, answer }

public struct OSLogMessage: ExpressibleByStringInterpolation, Sendable {
    let text: String
    public init(stringLiteral value: String) { text = value }
    public init(stringInterpolation: StringInterpolation) { text = stringInterpolation.text }
    public struct StringInterpolation: StringInterpolationProtocol, Sendable {
        var text = ""
        public init(literalCapacity: Int, interpolationCount: Int) {}
        public mutating func appendLiteral(_ literal: String) { text += literal }
        private mutating func append(_ value: String, _ privacy: OSLogPrivacy, _ fallback: Bool) { text += privacy.shown ?? fallback ? value : "<private>" }
        public mutating func appendInterpolation(_ value: @autoclosure () -> String, privacy: OSLogPrivacy = .auto) { append(value(), privacy, false) }
        public mutating func appendInterpolation<T: BinaryInteger>(_ value: @autoclosure () -> T, privacy: OSLogPrivacy = .auto) { append("\(value())", privacy, true) }
        public mutating func appendInterpolation(_ value: @autoclosure () -> Double, privacy: OSLogPrivacy = .auto) { append("\(value())", privacy, true) }
        public mutating func appendInterpolation(_ value: @autoclosure () -> Bool, privacy: OSLogPrivacy = .auto) { append("\(value())", privacy, true) }
        public mutating func appendInterpolation<T: BinaryFloatingPoint & CVarArg>(_ value: @autoclosure () -> T, format: OSLogFloatFormatting, privacy: OSLogPrivacy = .auto) { append(String(format: format.text, Double(value())), privacy, true) }
        public mutating func appendInterpolation<T: BinaryInteger>(_ value: @autoclosure () -> T, format: OSLogIntegerFormatting, privacy: OSLogPrivacy = .auto) { append(format.prefix + String(value(), radix: format.radix), privacy, true) }
        public mutating func appendInterpolation(_ value: @autoclosure () -> Bool, format: OSLogBoolFormat, privacy: OSLogPrivacy = .auto) { append(format == .answer ? value() ? "YES" : "NO" : "\(value())", privacy, true) }
        @_disfavoredOverload public mutating func appendInterpolation<T: CustomStringConvertible>(_ value: @autoclosure () -> T, privacy: OSLogPrivacy = .auto) { append(value().description, privacy, false) }
        @_disfavoredOverload public mutating func appendInterpolation(_ value: @autoclosure () -> Any?, privacy: OSLogPrivacy = .auto) { append(value().map { "\($0)" } ?? "(null)", privacy, false) }
    }
}

public struct OSLogType: RawRepresentable, Equatable, Sendable {
    public let rawValue: UInt8
    public init(rawValue: UInt8) { self.rawValue = rawValue }
    public init(_ rawValue: UInt8) { self.rawValue = rawValue }
    public static let `default` = OSLogType(0x00), info = OSLogType(0x01), debug = OSLogType(0x02), error = OSLogType(0x10), fault = OSLogType(0x11)
}

open class OSLog: NSObject, @unchecked Sendable {
    /// No instrument is attached here: an app that asks measures nothing.
    public var signpostsEnabled: Bool { false }
    public struct Category: Sendable { let name: String; public static let pointsOfInterest = Category(name: "PointsOfInterest"), dynamicTracing = Category(name: "DynamicTracing"), dynamicStackTracing = Category(name: "DynamicStackTracing") }
    let subsystem: String, category: String
    public init(subsystem: String, category: String) { self.subsystem = subsystem; self.category = category }
    public convenience init(subsystem: String, category: Category) { self.init(subsystem: subsystem, category: category.name) }
    public static let `default` = OSLog(subsystem: "", category: ""), disabled = OSLog(subsystem: "", category: "disabled")
    open func isEnabled(type: OSLogType) -> Bool { self !== OSLog.disabled }
}

public struct Logger: Sendable {
    let log: OSLog
    public init() { log = .default }
    public init(subsystem: String, category: String) { log = OSLog(subsystem: subsystem, category: category) }
    public init(_ log: OSLog) { self.log = log }
    public func log(level: OSLogType, _ message: OSLogMessage) {
        guard log.isEnabled(type: level) else { return }
        let from = [log.subsystem, log.category].filter { !$0.isEmpty }.joined(separator: ":")
        FileHandle.standardError.write(Data("\(from.isEmpty ? "" : "[\(from)] ")\(message.text)\n".utf8))
    }
    public func log(_ message: OSLogMessage) { log(level: .default, message) }
    public func notice(_ message: OSLogMessage) { log(level: .default, message) }
    public func info(_ message: OSLogMessage) { log(level: .info, message) }
    public func debug(_ message: OSLogMessage) { log(level: .debug, message) }
    public func trace(_ message: OSLogMessage) { log(level: .debug, message) }
    public func warning(_ message: OSLogMessage) { log(level: .error, message) }
    public func error(_ message: OSLogMessage) { log(level: .error, message) }
    public func critical(_ message: OSLogMessage) { log(level: .fault, message) }
    public func fault(_ message: OSLogMessage) { log(level: .fault, message) }
}

/// The C function's format string, its `%{public}@` arguments in their places.
public func os_log(_ message: StaticString, dso: UnsafeRawPointer? = nil, log: OSLog = .default, type: OSLogType = .default, _ args: CVarArg...) {
    let format = "\(message)".replacingOccurrences(of: "%\\{[^}]*\\}", with: "%", options: .regularExpression)
    Logger(log).log(level: type, OSLogMessage(stringLiteral: String(format: format, arguments: args)))
}
/// With what Objective-C bridges and Swift alone does not: a dictionary, an array.
@_disfavoredOverload
public func os_log(_ message: StaticString, dso: UnsafeRawPointer? = nil, log: OSLog = .default, type: OSLogType = .default, _ args: Any...) {
    Logger(log).log(level: type, OSLogMessage(stringLiteral: (["\(message)"] + args.map { "\($0)" }).joined(separator: " ")))
}
/// A type before the C function's format string.
public func os_log(_ type: OSLogType, dso: UnsafeRawPointer? = nil, log: OSLog = .default, _ message: StaticString, _ args: CVarArg...) {
    let format = "\(message)".replacingOccurrences(of: "%\\{[^}]*\\}", with: "%", options: .regularExpression)
    Logger(log).log(level: type, OSLogMessage(stringLiteral: String(format: format, arguments: args)))
}
@_disfavoredOverload
public func os_log(_ type: OSLogType, dso: UnsafeRawPointer? = nil, log: OSLog = .default, _ message: OSLogMessage) { Logger(log).log(level: type, message) }

// MARK: - Signposts
// Marks for Instruments, which is not here: they compile and go nowhere.

public struct OSSignpostType: RawRepresentable, Equatable, Sendable {
    public let rawValue: UInt8
    public init(rawValue: UInt8) { self.rawValue = rawValue }
    public static let event = OSSignpostType(rawValue: 0), begin = OSSignpostType(rawValue: 1), end = OSSignpostType(rawValue: 2)
}
public struct OSSignpostID: RawRepresentable, Hashable, Sendable {
    public let rawValue: UInt64
    public init(rawValue: UInt64) { self.rawValue = rawValue }
    public init(_ value: UInt64) { rawValue = value }
    /// One not given before.
    public init(log: OSLog) { rawValue = .random(in: 1 ..< 0xEEEE_B0B5_B2B2_EEEE) }
    /// The same for the same object.
    public init(log: OSLog, object: AnyObject) { rawValue = UInt64(UInt(bitPattern: ObjectIdentifier(object).hashValue)) }
    public static let exclusive = OSSignpostID(0xEEEE_B0B5_B2B2_EEEE), invalid = OSSignpostID(.max), null = OSSignpostID(0)
}
public func os_signpost(_ type: OSSignpostType, dso: UnsafeRawPointer? = nil, log: OSLog, name: StaticString, signpostID: OSSignpostID = .exclusive) {}
public func os_signpost(_ type: OSSignpostType, dso: UnsafeRawPointer? = nil, log: OSLog, name: StaticString, signpostID: OSSignpostID = .exclusive, _ format: StaticString, _ arguments: CVarArg...) {}

public struct OSSignpostIntervalState: Sendable { public let signpostID: OSSignpostID }
public struct OSSignposter: Sendable {
    let log: OSLog
    public init() { log = .default }
    public init(logHandle: OSLog) { log = logHandle }
    public init(logger: Logger) { log = logger.log }
    public init(subsystem: String, category: String) { log = OSLog(subsystem: subsystem, category: category) }
    public static let disabled = OSSignposter(logHandle: .disabled)
    public var isEnabled: Bool { false }
    public func makeSignpostID() -> OSSignpostID { OSSignpostID(log: log) }
    public func makeSignpostID(from object: AnyObject) -> OSSignpostID { OSSignpostID(log: log, object: object) }
    public func beginInterval(_ name: StaticString, id: OSSignpostID = .exclusive) -> OSSignpostIntervalState { OSSignpostIntervalState(signpostID: id) }
    public func beginInterval(_ name: StaticString, id: OSSignpostID = .exclusive, _ message: OSLogMessage) -> OSSignpostIntervalState { OSSignpostIntervalState(signpostID: id) }
    public func endInterval(_ name: StaticString, _ state: OSSignpostIntervalState) {}
    public func endInterval(_ name: StaticString, _ state: OSSignpostIntervalState, _ message: OSLogMessage) {}
    public func emitEvent(_ name: StaticString, id: OSSignpostID = .exclusive) {}
    public func emitEvent(_ name: StaticString, id: OSSignpostID = .exclusive, _ message: OSLogMessage) {}
    public func withIntervalSignpost<T>(_ name: StaticString, id: OSSignpostID = .exclusive, around task: () throws -> T) rethrows -> T { try task() }
}

/// A lock around a value, as os's.
public struct OSAllocatedUnfairLock<State>: @unchecked Sendable {
    private final class Box { let lock = NSLock(); var state: State; init(_ s: State) { state = s } }
    private let box: Box
    public init(initialState: State) { box = Box(initialState) }
    public init(uncheckedState: State) { box = Box(uncheckedState) }
    public func withLock<R>(_ body: (inout State) throws -> R) rethrows -> R { box.lock.lock(); defer { box.lock.unlock() }; return try body(&box.state) }
    public func withLockUnchecked<R>(_ body: (inout State) throws -> R) rethrows -> R { try withLock(body) }
    public func withLockIfAvailable<R>(_ body: (inout State) throws -> R) rethrows -> R? { guard box.lock.try() else { return nil }; defer { box.lock.unlock() }; return try body(&box.state) }
}
extension OSAllocatedUnfairLock where State == Void { public init() { self.init(initialState: ()) } }
