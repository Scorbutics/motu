// Sentry, the crash reporter (its SDK is Objective-C and C, which Linux's apps are not given): its names as its
// public documentation gives them, sending nothing. No crash, event or trace leaves the process.
import Foundation

public enum SentryLevel: UInt, Sendable { case none = 0, debug, info, warning, error, fatal }

public final class User: NSObject {
    public var userId: String?, email: String?, username: String?, ipAddress: String?, data: [String: Any]?
    public override init() {}
    public init(userId: String) { self.userId = userId }
}
public final class Breadcrumb: NSObject {
    public var level: SentryLevel = .info, category = "", timestamp: Date? = Date(), type: String?, message: String?, data: [String: Any]?
    public override init() {}
    public init(level: SentryLevel, category: String) { self.level = level; self.category = category }
    public func setData(value: Any?, key: String) { if let value { data = (data ?? [:]).merging([key: value]) { $1 } } else { data?[key] = nil } }
}
public final class SentryRequest: NSObject {
    public var url: String?, queryString: String?, method: String?, cookies: String?, fragment: String?, headers: [String: String]?
    public override init() {}
}
public final class SentryMessage: NSObject {
    public let formatted: String
    public var message: String?, params: [String]?
    public init(formatted: String) { self.formatted = formatted }
}
public final class Frame: NSObject {
    public var symbolAddress: String?, fileName: String?, function: String?, module: String?, package: String?, imageAddress: String?, instructionAddress: String?
    public var platform: String?, lineNumber: NSNumber?, columnNumber: NSNumber?, inApp: NSNumber?, stackStart: NSNumber?
    public override init() {}
}
public final class SentryStacktrace: NSObject {
    public var frames: [Frame], registers: [String: String], snapshot: NSNumber?
    public init(frames: [Frame], registers: [String: String]) { self.frames = frames; self.registers = registers }
}
public final class Mechanism: NSObject {
    public var type: String, desc: String?, data: [String: Any]?, handled: NSNumber?, synthetic: NSNumber?, helpLink: String?
    public init(type: String) { self.type = type }
}
public final class Exception: NSObject {
    public var value: String?, type: String?, mechanism: Mechanism?, module: String?, threadId: NSNumber?, stacktrace: SentryStacktrace?
    public init(value: String?, type: String?) { self.value = value; self.type = type }
}
public final class SentryThread: NSObject {
    public var threadId: NSNumber?, name: String?, stacktrace: SentryStacktrace?, crashed: NSNumber?, current: NSNumber?, isMain: NSNumber?
    public init(threadId: NSNumber?) { self.threadId = threadId }
}
public final class Event: NSObject {
    public var eventId = SentryId.empty, timestamp: Date? = Date(), exceptions: [Exception]?, threads: [SentryThread]?, stacktrace: SentryStacktrace?, serverName: String?, dist: String?
    public var platform = "cocoa", logger: String?, transaction: String?, type: String?, sdk: [String: Any]?, modules: [String: String]?
    public var level: SentryLevel, message: SentryMessage?, error: (any Error)?, request: SentryRequest?, breadcrumbs: [Breadcrumb]?, user: User?
    public var tags: [String: String]?, extra: [String: Any]?, context: [String: [String: Any]]?, environment: String?, releaseName: String?, fingerprint: [String]?
    public init(level: SentryLevel = .none) { self.level = level }
    public convenience init(error: any Error) { self.init(level: .error); self.error = error }
}
public final class Scope: NSObject {
    public override init() {}
    public func setLevel(_ level: SentryLevel) {}
    public func setUser(_ user: User?) {}
    public func setTag(value: String, key: String) {}
    public func removeTag(key: String) {}
    public func removeExtra(key: String) {}
    public func removeContext(key: String) {}
    public func setTags(_ tags: [String: String]?) {}
    public func setExtra(value: Any?, key: String) {}
    public func setExtras(_ extras: [String: Any]?) {}
    public func setContext(value: [String: Any], key: String) {}
    public func setFingerprint(_ fingerprint: [String]?) {}
    public func setEnvironment(_ environment: String?) {}
    public func addBreadcrumb(_ breadcrumb: Breadcrumb) {}
    public func clear() {}
}
public protocol Span: AnyObject {
    var data: [String: Any] { get }
    func setData(value: Any?, key: String)
    func setTag(value: String, key: String)
    func startChild(operation: String, description: String?) -> any Span
    func finish()
}
private final class NoSpan: Span {
    var data: [String: Any] { [:] }
    func setData(value: Any?, key: String) {}
    func setTag(value: String, key: String) {}
    func startChild(operation: String, description: String?) -> any Span { self }
    func finish() {}
}
public final class SentryReplayOptions: NSObject {
    public var sessionSampleRate: Float = 0, onErrorSampleRate: Float = 0, maskAllText = true, maskAllImages = true
    public override init() {}
}
public final class Options: NSObject {
    public var dsn: String?, debug = false, enabled = true, environment = "production", releaseName: String?, dist: String?
    public var sampleRate: NSNumber? = 1, tracesSampleRate: NSNumber?, profilesSampleRate: NSNumber?, maxBreadcrumbs: UInt = 100
    public var enableAutoSessionTracking = true, enableCaptureFailedRequests = true, enableCrashHandler = true, enableAppHangTracking = true
    public var enableScopePersistence = true, enableNetworkTracking = true, enableFileIOTracing = true, enableCoreDataTracing = true, enableUserInteractionTracing = true, enableUIViewControllerTracing = true, enableMetricKit = false, attachViewHierarchy = false, appHangTimeoutInterval: TimeInterval = 2, enableWatchdogTerminationTracking = true, enableNetworkBreadcrumbs = true, enableAutoBreadcrumbTracking = true, enableGraphQLOperationTracking = false
    public var enableAutoPerformanceTracing = true, enableSwizzling = true, attachStacktrace = true, attachScreenshot = false, sendDefaultPii = false
    public var initialScope: (Scope) -> Scope = { $0 }
    public var enablePersistingTracesWhenCrashing = false, enableDataSwizzling = true, enableFileManagerSwizzling = false, sessionReplay = SentryReplayOptions()
    public var beforeCaptureScreenshot: ((Event) -> Bool)?, beforeCaptureViewHierarchy: ((Event) -> Bool)?
    public var beforeSend: ((Event) -> Event?)?, beforeBreadcrumb: ((Breadcrumb) -> Breadcrumb?)?, beforeSendSpan: ((any Span) -> (any Span)?)?
    public override init() {}
}
public final class SentryId: NSObject { public static let empty = SentryId(); public var sentryIdString: String { String(repeating: "0", count: 32) } }

public final class SentrySDK: NSObject {
    public static var isEnabled: Bool { false }
    public static var span: (any Span)? { nil }
    public static func start(configureOptions: (Options) -> Void) {}
    public static func start(options: Options) {}
    @discardableResult public static func capture(event: Event) -> SentryId { .empty }
    @discardableResult public static func capture(error: any Error) -> SentryId { .empty }
    @discardableResult public static func capture(error: any Error, block: (Scope) -> Void) -> SentryId { .empty }
    @discardableResult public static func capture(message: String) -> SentryId { .empty }
    @discardableResult public static func capture(message: String, block: (Scope) -> Void) -> SentryId { .empty }
    public static func addBreadcrumb(_ crumb: Breadcrumb) {}
    public static func configureScope(_ callback: (Scope) -> Void) {}
    public static func setUser(_ user: User?) {}
    public static func startTransaction(name: String, operation: String) -> any Span { NoSpan() }
    public static func flush(timeout: TimeInterval) {}
    public static func pauseAppHangTracking() {}
    public static func resumeAppHangTracking() {}
    public static func crash() {}
    public static func close() {}
}
