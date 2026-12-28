// What a framework's hand-written Behaviour.swift is made of (docs/proposals/ios-apple-stubs.md, kind B):
// the arguments a generated body hands it, and callbacks delivered as iOS documents them (later, on
// the main queue, unless a framework documents otherwise).
import Foundation

public enum Arguments {
    /// The argument at `index` as a `T` (a completion handler is found by its type: `as? T` sees
    /// through @Sendable, which a function value may or may not carry).
    public static func get<T>(_ arguments: [Any], _ index: Int, _ type: T.Type = T.self) -> T? {
        guard index < arguments.count else { return nil }
        return arguments[index] as? T
    }

    /// The first argument that is a `T`.
    public static func first<T>(_ arguments: [Any], _ type: T.Type = T.self) -> T? {
        arguments.lazy.compactMap { $0 as? T }.first
    }
}

public enum Callback {
    /// After the call returns, on the main queue: a completion handler, as iOS delivers it.
    public static func later(_ body: @escaping @Sendable () -> Void) {
        #if os(WASI)
        pending.append(body)
        #else
        DispatchQueue.main.async(execute: body)
        #endif
    }

    #if os(WASI)
    /// WASI has no Dispatch: what was called back waits here until the host drains it, between frames.
    nonisolated(unsafe) private static var pending: [@Sendable () -> Void] = []

    /// Runs what waits; whether there was anything. What a callback adds waits for the next drain.
    public static func drain() -> Bool {
        let work = pending
        pending = []
        for body in work { body() }
        return !work.isEmpty
    }
    #endif
}

/// An authorization a knob holds: `permissions.<name>`, "granted", "denied", or "notDetermined"
/// (absent: the Simulator's own out-of-the-box answer, which is not determined).
public enum Permission {
    public static func state(_ name: String) -> String {
        Knobs.value("permissions.\(name)", default: "notDetermined")
    }
}
