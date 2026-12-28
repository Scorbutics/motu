#if os(WASI)
import OpenCombine

// Dispatch, which iOS's Foundation brings and WASI does not have: a page's module is one thread, so every queue
// is that thread's, and work given to one runs in the order it came, after what is running (the page runs the
// tasks due between its requests: MotuRenderer's Browser/Tasks.swift).

public enum DispatchTimeInterval: Equatable, Sendable {
    case seconds(Int), milliseconds(Int), microseconds(Int), nanoseconds(Int), never

    var seconds: Double {
        switch self {
        case let .seconds(n): return Double(n)
        case let .milliseconds(n): return Double(n) / 1e3
        case let .microseconds(n): return Double(n) / 1e6
        case let .nanoseconds(n): return Double(n) / 1e9
        case .never: return .infinity
        }
    }
}

public struct DispatchTime: Comparable, Sendable {
    /// Seconds since the module's own start.
    var seconds: Double
    private static let start = ContinuousClock.now

    public static func now() -> DispatchTime { DispatchTime(seconds: start.duration(to: .now) / .seconds(1)) }
    public static let distantFuture = DispatchTime(seconds: .infinity)
    public static func < (a: DispatchTime, b: DispatchTime) -> Bool { a.seconds < b.seconds }
    public static func + (a: DispatchTime, b: Double) -> DispatchTime { DispatchTime(seconds: a.seconds + b) }
    public static func + (a: DispatchTime, b: DispatchTimeInterval) -> DispatchTime { a + b.seconds }
}

public struct DispatchQoS: Equatable, Sendable {
    public enum QoSClass: Sendable { case background, utility, `default`, userInitiated, userInteractive, unspecified }
    public var qosClass: QoSClass
    public init(qosClass: QoSClass) { self.qosClass = qosClass }
    public static let background = DispatchQoS(qosClass: .background), utility = DispatchQoS(qosClass: .utility), `default` = DispatchQoS(qosClass: .default)
    public static let userInitiated = DispatchQoS(qosClass: .userInitiated), userInteractive = DispatchQoS(qosClass: .userInteractive), unspecified = DispatchQoS(qosClass: .unspecified)
}

public final class DispatchQueue: @unchecked Sendable {
    public let label: String
    public struct Attributes: OptionSet, Sendable {
        public let rawValue: Int
        public init(rawValue: Int) { self.rawValue = rawValue }
        public static let concurrent = Attributes(rawValue: 1), initiallyInactive = Attributes(rawValue: 2)
    }
    public enum AutoreleaseFrequency: Sendable { case inherit, workItem, never }
    /// Whatever it is asked to be, it is the one thread's (above).
    public init(label: String, qos: DispatchQoS = .unspecified, attributes: Attributes = [], autoreleaseFrequency: AutoreleaseFrequency = .inherit, target: DispatchQueue? = nil) { self.label = label }

    public static let main = DispatchQueue(label: "com.apple.main-thread")
    private static let shared = DispatchQueue(label: "com.apple.root.default-qos")
    public static func global(qos: DispatchQoS.QoSClass = .default) -> DispatchQueue { shared }

    /// (A barrier waits for what came before it, as all work here does.)
    public func async(group: DispatchGroup? = nil, qos: DispatchQoS = .unspecified, flags: DispatchWorkItemFlags = [], execute work: @escaping () -> Void) {
        group?.enter()
        after(0) { work(); group?.leave() }
    }
    public func asyncAfter(deadline: DispatchTime, qos: DispatchQoS = .unspecified, flags: DispatchWorkItemFlags = [], execute work: @escaping () -> Void) { after(deadline.seconds - DispatchTime.now().seconds, work) }
    public func sync<T>(flags: DispatchWorkItemFlags = [], execute work: () throws -> T) rethrows -> T { try work() }

    fileprivate func after(_ seconds: Double, _ work: @escaping () -> Void) {
        guard seconds < .infinity else { return }
        nonisolated(unsafe) let work = work
        Task { @MainActor in
            if seconds > 0 { try? await Task.sleep(for: .seconds(seconds)) }
            work()
        }
    }
}

/// Work that can be called off until it starts.
public final class DispatchWorkItem: @unchecked Sendable {
    private let block: () -> Void
    public private(set) var isCancelled = false
    public init(qos: DispatchQoS = .unspecified, flags: DispatchWorkItemFlags = [], block: @escaping () -> Void) { self.block = block }
    public func perform() { if !isCancelled { block() } }
    public func cancel() { isCancelled = true }
}
extension DispatchQueue {
    public func async(execute work: DispatchWorkItem) { async { work.perform() } }
    public func asyncAfter(deadline: DispatchTime, execute work: DispatchWorkItem) { asyncAfter(deadline: deadline) { work.perform() } }
}

public struct DispatchWorkItemFlags: OptionSet, Sendable {
    public let rawValue: UInt
    public init(rawValue: UInt) { self.rawValue = rawValue }
    public static let barrier = Self(rawValue: 1), detached = Self(rawValue: 2), assignCurrentContext = Self(rawValue: 4)
    public static let noQoS = Self(rawValue: 8), inheritQoS = Self(rawValue: 16), enforceQoS = Self(rawValue: 32)
}

/// Told once all that entered has left.
public final class DispatchGroup: @unchecked Sendable {
    private var inside = 0, told: [(DispatchQueue, () -> Void)] = []
    public init() {}
    public func enter() { inside += 1 }
    public func leave() {
        inside -= 1
        if inside == 0 { let due = told; told = []; for (queue, work) in due { queue.async(execute: work) } }
    }
    public func notify(queue: DispatchQueue, execute work: @escaping () -> Void) {
        if inside == 0 { queue.async(execute: work) } else { told.append((queue, work)) }
    }
}

public protocol DispatchSourceProtocol: AnyObject {
    func setEventHandler(qos: DispatchQoS, flags: DispatchWorkItemFlags, handler: (() -> Void)?)
    func setCancelHandler(qos: DispatchQoS, flags: DispatchWorkItemFlags, handler: (() -> Void)?)
    func resume()
    func activate()
    func suspend()
    func cancel()
    var isCancelled: Bool { get }
}
extension DispatchSourceProtocol {
    public func setEventHandler(handler: (() -> Void)?) { setEventHandler(qos: .unspecified, flags: [], handler: handler) }
    public func setCancelHandler(handler: (() -> Void)?) { setCancelHandler(qos: .unspecified, flags: [], handler: handler) }
}
public protocol DispatchSourceTimer: DispatchSourceProtocol {
    func schedule(deadline: DispatchTime, repeating interval: Double, leeway: DispatchTimeInterval)
}
extension DispatchSourceTimer {
    public func schedule(deadline: DispatchTime, repeating interval: DispatchTimeInterval = .never, leeway: DispatchTimeInterval = .nanoseconds(0)) { schedule(deadline: deadline, repeating: interval.seconds, leeway: leeway) }
    public func schedule(deadline: DispatchTime, repeating interval: Double) { schedule(deadline: deadline, repeating: interval, leeway: .nanoseconds(0)) }
}
/// The timers alone: files, sockets and signals have no events here.
public final class DispatchSource: DispatchSourceTimer {
    public struct TimerFlags: OptionSet, Sendable {
        public let rawValue: UInt
        public init(rawValue: UInt) { self.rawValue = rawValue }
        public static let strict = Self(rawValue: 1)
    }
    public static func makeTimerSource(flags: TimerFlags = [], queue: DispatchQueue? = nil) -> any DispatchSourceTimer { DispatchSource(queue ?? .global()) }

    private let queue: DispatchQueue
    private var event: (() -> Void)?, ended: (() -> Void)?, due: DispatchTime?, interval = Double.infinity
    private var isRunning = false, turn = 0
    public private(set) var isCancelled = false
    private init(_ queue: DispatchQueue) { self.queue = queue }

    public func setEventHandler(qos: DispatchQoS, flags: DispatchWorkItemFlags, handler: (() -> Void)?) { event = handler }
    public func setCancelHandler(qos: DispatchQoS, flags: DispatchWorkItemFlags, handler: (() -> Void)?) { ended = handler }
    public func schedule(deadline: DispatchTime, repeating interval: Double, leeway: DispatchTimeInterval) { (due, self.interval) = (deadline, interval); wait() }
    public func resume() { isRunning = true; wait() }
    public func activate() { resume() }
    public func suspend() { isRunning = false; turn += 1 }
    public func cancel() {
        guard !isCancelled else { return }
        isCancelled = true
        if let ended { queue.async(execute: ended) }
        (event, ended) = (nil, nil)
    }
    private func wait() {
        guard isRunning, !isCancelled, let due else { return }
        turn += 1
        let mine = turn
        // (Unreferenced, a source stops, as Dispatch's does.)
        queue.asyncAfter(deadline: due) { [weak self] in
            guard let self, turn == mine, !isCancelled else { return }
            self.due = interval < .infinity ? max(due + interval, .now()) : nil
            event?()
            if turn == mine { wait() }
        }
    }
}

/// With one thread, a wait that would have to wait never ends: said, not hung.
public final class DispatchSemaphore: @unchecked Sendable {
    private var value: Int
    public init(value: Int) { self.value = value }
    public func wait() {
        guard value > 0 else { fatalError("DispatchSemaphore: waiting for a signal that no other thread can send") }
        value -= 1
    }
    @discardableResult
    public func signal() -> Int { value += 1; return 0 }
}

extension DispatchQueue: Scheduler {
    public struct SchedulerTimeType: Strideable, Sendable {
        public var dispatchTime: DispatchTime
        public init(_ time: DispatchTime) { dispatchTime = time }
        public func distance(to other: SchedulerTimeType) -> Stride { Stride(seconds: other.dispatchTime.seconds - dispatchTime.seconds) }
        public func advanced(by n: Stride) -> SchedulerTimeType { SchedulerTimeType(dispatchTime + n.interval) }

        public struct Stride: SchedulerTimeIntervalConvertible, Comparable, SignedNumeric, ExpressibleByFloatLiteral, Sendable {
            var interval: Double
            init(seconds: Double) { interval = seconds }
            public init(integerLiteral value: Int) { interval = Double(value) }
            public init(floatLiteral value: Double) { interval = value }
            public init?<T: BinaryInteger>(exactly source: T) { interval = Double(source) }
            public var magnitude: Double { interval.magnitude }
            public static func < (a: Stride, b: Stride) -> Bool { a.interval < b.interval }
            public static func + (a: Stride, b: Stride) -> Stride { Stride(seconds: a.interval + b.interval) }
            public static func - (a: Stride, b: Stride) -> Stride { Stride(seconds: a.interval - b.interval) }
            public static func * (a: Stride, b: Stride) -> Stride { Stride(seconds: a.interval * b.interval) }
            public static func += (a: inout Stride, b: Stride) { a = a + b }
            public static func -= (a: inout Stride, b: Stride) { a = a - b }
            public static func *= (a: inout Stride, b: Stride) { a = a * b }
            public static func seconds(_ s: Int) -> Stride { Stride(seconds: Double(s)) }
            public static func seconds(_ s: Double) -> Stride { Stride(seconds: s) }
            public static func milliseconds(_ ms: Int) -> Stride { Stride(seconds: Double(ms) / 1e3) }
            public static func microseconds(_ us: Int) -> Stride { Stride(seconds: Double(us) / 1e6) }
            public static func nanoseconds(_ ns: Int) -> Stride { Stride(seconds: Double(ns) / 1e9) }
        }
    }

    public struct SchedulerOptions { public init() {} }
    public var now: SchedulerTimeType { SchedulerTimeType(.now()) }
    public var minimumTolerance: SchedulerTimeType.Stride { .seconds(0) }

    public func schedule(options: SchedulerOptions?, _ action: @escaping () -> Void) { async(execute: action) }
    public func schedule(after date: SchedulerTimeType, tolerance: SchedulerTimeType.Stride, options: SchedulerOptions?, _ action: @escaping () -> Void) {
        asyncAfter(deadline: date.dispatchTime, execute: action)
    }
    public func schedule(after date: SchedulerTimeType, interval: SchedulerTimeType.Stride, tolerance: SchedulerTimeType.Stride, options: SchedulerOptions?, _ action: @escaping () -> Void) -> Cancellable {
        let repeats = Repeats()
        func again(_ at: SchedulerTimeType) {
            schedule(after: at, tolerance: tolerance, options: options) {
                guard !repeats.stopped else { return }
                action()
                again(at.advanced(by: interval))
            }
        }
        again(date)
        return AnyCancellable { repeats.stopped = true }
    }
    private final class Repeats { var stopped = false }
}
#endif
