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
}

public final class DispatchQueue: @unchecked Sendable {
    public let label: String
    public init(label: String) { self.label = label }

    public static let main = DispatchQueue(label: "com.apple.main-thread")
    private static let shared = DispatchQueue(label: "com.apple.root.default-qos")
    public static func global(qos: DispatchQoS.QoSClass = .default) -> DispatchQueue { shared }

    public func async(execute work: @escaping () -> Void) { after(0, work) }
    public func asyncAfter(deadline: DispatchTime, execute work: @escaping () -> Void) { after(deadline.seconds - DispatchTime.now().seconds, work) }
    public func sync<T>(execute work: () throws -> T) rethrows -> T { try work() }

    fileprivate func after(_ seconds: Double, _ work: @escaping () -> Void) {
        guard seconds < .infinity else { return }
        nonisolated(unsafe) let work = work
        Task { @MainActor in
            if seconds > 0 { try? await Task.sleep(for: .seconds(seconds)) }
            work()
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
