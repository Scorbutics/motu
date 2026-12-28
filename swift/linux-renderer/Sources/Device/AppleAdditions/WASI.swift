// What iOS's Foundation has and WebAssembly's leaves out, for want of threads and sockets: a page's module is one
// thread, whose work MotuCombine's queues hold (DispatchQueue.swift). Operations run there, between frames.
// URLSession IS OFFLINE: every request fails as a device's with no network does (`URLError.notConnectedToInternet`), later.
#if os(WASI)
// (Exported: Foundation has these names too, unavailable, which this module's then stand before.)
@_exported import Foundation
@_exported import MotuCombine

// Foundation's own `Timer` is there, on CoreFoundation's run loop, which is not: these are the functions of it that `Timer`
// calls, by their C names, each timer waiting on the main queue.
extension RunLoop {
    public static let main = RunLoop()
    public static var current: RunLoop { main }
    public var currentMode: RunLoop.Mode? { .default }
    /// Every mode is the one loop there is.
    public func add(_ timer: Timer, forMode mode: RunLoop.Mode) { LoopTimer.of[UnsafeMutableRawPointer(Unmanaged.passUnretained(timer).toOpaque())]?.object?.start() }
    public func perform(_ block: @escaping () -> Void) { DispatchQueue.main.async(execute: block) }
}

private final class LoopTimer {
    typealias Callout = @convention(c) (UnsafeMutableRawPointer?, UnsafeMutableRawPointer?) -> Void
    typealias Release = @convention(c) (UnsafeRawPointer?) -> Void
    struct Weak { weak var object: LoopTimer? }
    /// By the `Timer` each is of.
    nonisolated(unsafe) static var of: [UnsafeMutableRawPointer: Weak] = [:]

    var due: Double
    let interval: Double, callout: Callout, info: UnsafeMutableRawPointer?, release: Release?
    var tolerance = 0.0, isValid = true, isStarted = false
    init(due: Double, interval: Double, callout: @escaping Callout, info: UnsafeMutableRawPointer?, release: Release?) {
        (self.due, self.interval, self.callout, self.info, self.release) = (due, interval, callout, info, release)
        if let info { Self.of[info] = Weak(object: self) }
    }
    func start() {
        guard isValid, !isStarted else { return }
        isStarted = true
        wait()
    }
    private func wait() {
        let asked = due
        DispatchQueue.main.asyncAfter(deadline: .now() + max(0, due - Date().timeIntervalSinceReferenceDate)) { [self] in
            guard isValid, due == asked else { return }
            // The next one is by the first's clock; those a slow frame missed are not made up for.
            let now = Date().timeIntervalSinceReferenceDate
            if interval > 0 { due += interval * max(1, ((now - due) / interval).rounded(.up)) }
            callout(Unmanaged.passUnretained(self).toOpaque(), info)
            if interval > 0 { if isValid { wait() } } else { invalidate() }
        }
    }
    func move(to date: Double) { due = date; if isStarted, isValid { wait() } }
    func invalidate() {
        guard isValid else { return }
        isValid = false
        if let info { Self.of[info] = nil; release?(info) }
    }
    static func at(_ timer: UnsafeRawPointer) -> LoopTimer { Unmanaged<LoopTimer>.fromOpaque(timer).takeUnretainedValue() }
}
private let theLoop = NSObject()

/// CFRunLoopTimerContext.
private struct TimerContext {
    var version: Int, info: UnsafeMutableRawPointer?
    var retain: (@convention(c) (UnsafeRawPointer?) -> UnsafeRawPointer?)?, release: LoopTimer.Release?, describe: UnsafeRawPointer?
}
@_cdecl("CFRunLoopGetCurrent") func motuLoop() -> UnsafeMutableRawPointer { Unmanaged.passUnretained(theLoop).toOpaque() }
@_cdecl("CFRunLoopTimerCreate") func motuTimer(_ allocator: UnsafeRawPointer?, _ due: Double, _ interval: Double, _ flags: UInt, _ order: Int, _ callout: @escaping @convention(c) (UnsafeMutableRawPointer?, UnsafeMutableRawPointer?) -> Void, _ context: UnsafeMutableRawPointer?) -> UnsafeMutableRawPointer {
    let context = context?.load(as: TimerContext.self)
    let info = context.flatMap { c in c.retain.map { UnsafeMutableRawPointer(mutating: $0(c.info)) } ?? c.info }
    return Unmanaged.passRetained(LoopTimer(due: due, interval: interval, callout: callout, info: info, release: context?.release)).toOpaque()
}
@_cdecl("CFRunLoopAddTimer") func motuAdd(_ loop: UnsafeRawPointer?, _ timer: UnsafeRawPointer, _ mode: UnsafeRawPointer?) { LoopTimer.at(timer).start() }
@_cdecl("CFRunLoopTimerGetInterval") func motuInterval(_ timer: UnsafeRawPointer) -> Double { LoopTimer.at(timer).interval }
@_cdecl("CFRunLoopTimerGetNextFireDate") func motuDue(_ timer: UnsafeRawPointer) -> Double { LoopTimer.at(timer).due }
@_cdecl("CFRunLoopTimerSetNextFireDate") func motuMove(_ timer: UnsafeRawPointer, _ due: Double) { LoopTimer.at(timer).move(to: due) }
@_cdecl("CFRunLoopTimerGetTolerance") func motuTolerance(_ timer: UnsafeRawPointer) -> Double { LoopTimer.at(timer).tolerance }
@_cdecl("CFRunLoopTimerSetTolerance") func motuTolerate(_ timer: UnsafeRawPointer, _ tolerance: Double) { LoopTimer.at(timer).tolerance = tolerance }
@_cdecl("CFRunLoopTimerInvalidate") func motuInvalidate(_ timer: UnsafeRawPointer) { LoopTimer.at(timer).invalidate() }
@_cdecl("CFRunLoopTimerIsValid") func motuIsValid(_ timer: UnsafeRawPointer) -> UInt8 { LoopTimer.at(timer).isValid ? 1 : 0 }

public final class Thread: NSObject, @unchecked Sendable {
    public static let main = Thread()
    public static var current: Thread { main }
    public static var isMainThread: Bool { true }
    public var isMainThread: Bool { true }
    public var name: String? = "main"
    public let threadDictionary = NSMutableDictionary()
    public static var callStackSymbols: [String] { [] }
}

open class Operation: NSObject, @unchecked Sendable {
    public enum QueuePriority: Int, Sendable { case veryLow = -8, low = -4, normal = 0, high = 4, veryHigh = 8 }
    open private(set) var isCancelled = false
    open private(set) var isExecuting = false
    open private(set) var isFinished = false
    open var isAsynchronous: Bool { false }
    open var isReady: Bool { dependencies.allSatisfy(\.isFinished) }
    open var queuePriority = QueuePriority.normal
    open var name: String?
    open var completionBlock: (@Sendable () -> Void)?
    public private(set) var dependencies: [Operation] = []
    open func addDependency(_ op: Operation) { dependencies.append(op) }
    open func removeDependency(_ op: Operation) { dependencies.removeAll { $0 === op } }
    open func cancel() { isCancelled = true }
    open func main() {}
    open func start() {
        if !isCancelled { isExecuting = true; main(); isExecuting = false }
        isFinished = true
        completionBlock?()
    }
    open func waitUntilFinished() { if !isFinished, !isExecuting { start() } }
}
open class BlockOperation: Operation, @unchecked Sendable {
    private var blocks: [() -> Void]
    public init(block: @escaping () -> Void) { blocks = [block] }
    open func addExecutionBlock(_ block: @escaping () -> Void) { blocks.append(block) }
    open override func main() { for block in blocks { block() } }
}
open class OperationQueue: NSObject, @unchecked Sendable {
    public static let defaultMaxConcurrentOperationCount = -1
    public static let main = OperationQueue()
    public static var current: OperationQueue? { main }
    open var name: String?
    open var maxConcurrentOperationCount = OperationQueue.defaultMaxConcurrentOperationCount
    open var isSuspended = false { didSet { if !isSuspended { next() } } }
    open var underlyingQueue: DispatchQueue?
    public private(set) var operations: [Operation] = []
    open var operationCount: Int { operations.count }
    open func addOperation(_ op: Operation) { operations.append(op); next() }
    open func addOperation(_ block: @escaping () -> Void) { addOperation(BlockOperation(block: block)) }
    open func addOperations(_ ops: [Operation], waitUntilFinished wait: Bool) { ops.forEach(addOperation); if wait { waitUntilAllOperationsAreFinished() } }
    open func cancelAllOperations() { for op in operations { op.cancel() } }
    open func waitUntilAllOperationsAreFinished() { while run() {} }
    private func next() { DispatchQueue.main.async { [self] in if !isSuspended, run() { next() } } }
    private func run() -> Bool {
        guard let i = operations.firstIndex(where: \.isReady) else { return false }
        operations.remove(at: i).start()
        return true
    }
}

open class Progress: NSObject, @unchecked Sendable {
    open var totalUnitCount: Int64, completedUnitCount: Int64 = 0
    open private(set) var isCancelled = false
    open var cancellationHandler: (@Sendable () -> Void)?
    public init(totalUnitCount: Int64) { self.totalUnitCount = totalUnitCount }
    open var fractionCompleted: Double { totalUnitCount > 0 ? Double(completedUnitCount) / Double(totalUnitCount) : 0 }
    open var isFinished: Bool { totalUnitCount > 0 && completedUnitCount >= totalUnitCount }
    open func cancel() { guard !isCancelled else { return }; isCancelled = true; cancellationHandler?() }
}

extension NotificationCenter {
    private final class Observer: NSObject { let id: Int; init(_ id: Int) { self.id = id } }
    /// By name, or every name (nil); told on `queue` when it is given one.
    public func addObserver(forName name: Notification.Name?, object: Any?, queue: OperationQueue?, using block: @escaping @Sendable (Notification) -> Void) -> any NSObjectProtocol {
        Observer(observe(name, object as AnyObject?) { note in
            if let queue { nonisolated(unsafe) let note = note; queue.addOperation { block(note) } } else { block(note) }
        })
    }
    public func removeObserver(_ observer: Any) { if let observer = observer as? Observer { forget(observer.id) } }
    public func removeObserver(_ observer: Any, name: Notification.Name?, object: Any?) { removeObserver(observer) }
}

extension Data.WritingOptions {
    /// Its files are the page's, which nothing else reads while they are written.
    public static var atomic: Data.WritingOptions { [] }
}

// MARK: - URLSession

public struct URLRequest: Hashable, Sendable {
    public enum CachePolicy: UInt, Sendable { case useProtocolCachePolicy, reloadIgnoringLocalCacheData, returnCacheDataElseLoad, returnCacheDataDontLoad }
    public var url: URL?
    public var cachePolicy: CachePolicy, timeoutInterval: TimeInterval
    public var httpMethod: String? = "GET", httpBody: Data?, allHTTPHeaderFields: [String: String]? = [:]
    public init(url: URL, cachePolicy: CachePolicy = .useProtocolCachePolicy, timeoutInterval: TimeInterval = 60) { (self.url, self.cachePolicy, self.timeoutInterval) = (url, cachePolicy, timeoutInterval) }
    public func value(forHTTPHeaderField field: String) -> String? { allHTTPHeaderFields?.first { $0.key.lowercased() == field.lowercased() }?.value }
    public mutating func setValue(_ value: String?, forHTTPHeaderField field: String) { allHTTPHeaderFields?[field] = value }
    public mutating func addValue(_ value: String, forHTTPHeaderField field: String) { setValue(self.value(forHTTPHeaderField: field).map { "\($0),\(value)" } ?? value, forHTTPHeaderField: field) }
}
open class URLResponse: NSObject, @unchecked Sendable {
    public let url: URL?, mimeType: String?, expectedContentLength: Int64, textEncodingName: String?
    public init(url: URL, mimeType: String?, expectedContentLength: Int, textEncodingName: String?) { (self.url, self.mimeType, self.expectedContentLength, self.textEncodingName) = (url, mimeType, Int64(expectedContentLength), textEncodingName) }
}
open class HTTPURLResponse: URLResponse, @unchecked Sendable {
    public let statusCode: Int, allHeaderFields: [AnyHashable: Any]
    public init?(url: URL, statusCode: Int, httpVersion: String?, headerFields: [String: String]?) {
        (self.statusCode, allHeaderFields) = (statusCode, headerFields ?? [:])
        super.init(url: url, mimeType: headerFields?["Content-Type"], expectedContentLength: -1, textEncodingName: nil)
    }
}
public final class URLCredential: NSObject, @unchecked Sendable {
    public enum Persistence: UInt, Sendable { case none, forSession, permanent, synchronizable }
    public let user: String?, password: String?, persistence: Persistence
    public init(user: String, password: String, persistence: Persistence) { (self.user, self.password, self.persistence) = (user, password, persistence) }
}
public final class URLAuthenticationChallenge: NSObject, @unchecked Sendable {}
open class URLProtectionSpace: NSObject, @unchecked Sendable {
    public let host: String, port: Int, `protocol`: String?, realm: String?, authenticationMethod: String
    public init(host: String, port: Int, protocol: String?, realm: String?, authenticationMethod: String?) {
        (self.host, self.port, self.protocol, self.realm, self.authenticationMethod) = (host, port, `protocol`, realm, authenticationMethod ?? "NSURLAuthenticationMethodDefault")
    }
}
open class URLSessionConfiguration: NSObject, @unchecked Sendable {
    public static var `default`: URLSessionConfiguration { .init() }
    public static var ephemeral: URLSessionConfiguration { .init() }
    open var timeoutIntervalForRequest: TimeInterval = 60, timeoutIntervalForResource: TimeInterval = 604800
    open var httpAdditionalHeaders: [AnyHashable: Any]?
}
open class URLSessionTask: NSObject, @unchecked Sendable {
    public enum State: Int, Sendable { case running, suspended, canceling, completed }
    public private(set) var state = State.suspended
    public let originalRequest: URLRequest?
    private let done: (any Error) -> Void
    init(_ request: URLRequest, _ done: @escaping (any Error) -> Void) { (originalRequest, self.done) = (request, done) }
    open func resume() {
        guard state == .suspended else { return }
        state = .running
        DispatchQueue.main.async { [self] in guard state != .completed else { return }; finish(state == .canceling ? .cancelled : .notConnectedToInternet) }
    }
    open func suspend() {}
    open func cancel() { if state == .running { state = .canceling } }
    private func finish(_ code: URLError.Code) { state = .completed; done(URLError(code)) }
}
public final class URLSessionDataTask: URLSessionTask, @unchecked Sendable {}
public final class URLSessionDownloadTask: URLSessionTask, @unchecked Sendable {}
public protocol URLSessionDelegate: NSObjectProtocol {}
public protocol URLSessionTaskDelegate: URLSessionDelegate {}
public protocol URLSessionDataDelegate: URLSessionTaskDelegate {}
public protocol URLSessionDownloadDelegate: URLSessionTaskDelegate {}
open class URLSession: NSObject, @unchecked Sendable {
    public enum AuthChallengeDisposition: Int, Sendable { case useCredential, performDefaultHandling, cancelAuthenticationChallenge, rejectProtectionSpace }
    public static let shared = URLSession(configuration: .default)
    public let configuration: URLSessionConfiguration
    public init(configuration: URLSessionConfiguration) { self.configuration = configuration }
    public convenience init(configuration: URLSessionConfiguration, delegate: (any URLSessionDelegate)?, delegateQueue: OperationQueue?) { self.init(configuration: configuration) }
    open func dataTask(with request: URLRequest, completionHandler: @escaping @Sendable (Data?, URLResponse?, (any Error)?) -> Void) -> URLSessionDataTask { URLSessionDataTask(request) { completionHandler(nil, nil, $0) } }
    open func dataTask(with url: URL, completionHandler: @escaping @Sendable (Data?, URLResponse?, (any Error)?) -> Void) -> URLSessionDataTask { dataTask(with: URLRequest(url: url), completionHandler: completionHandler) }
    open func downloadTask(with request: URLRequest, completionHandler: @escaping @Sendable (URL?, URLResponse?, (any Error)?) -> Void) -> URLSessionDownloadTask { URLSessionDownloadTask(request) { completionHandler(nil, nil, $0) } }
    open func data(for request: URLRequest) async throws -> (Data, URLResponse) { throw URLError(.notConnectedToInternet) }
    open func data(from url: URL) async throws -> (Data, URLResponse) { throw URLError(.notConnectedToInternet) }
    open func invalidateAndCancel() {}
    open func finishTasksAndInvalidate() {}
}

/// The C library's stream, which its module leaves out: apps only pass it on.
public struct FILE {}
/// What a request that was answered took: none is here.
open class URLSessionTaskMetrics: NSObject, @unchecked Sendable { open var redirectCount: Int { 0 } }
public final class HTTPCookie: NSObject, @unchecked Sendable {}
/// Dispatch's bytes, which nothing here makes.
public struct DispatchData: Sendable {}
#endif
