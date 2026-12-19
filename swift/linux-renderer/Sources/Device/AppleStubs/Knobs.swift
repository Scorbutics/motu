// KNOBS and WITNESSES (docs/proposals/ios-apple-stubs.md, kind B): what a device or service stub may
// answer, and what it records. A stub answers what a knob says, or the Simulator's out-of-the-box
// answer the oracle measured (its default); it records what it was asked as a witness; it never
// invents an answer. The renderer sets the knobs from a mount's `_device` (MotuProtocol.DeviceKnobs)
// and sends the witnesses with each answer, as Android's renderer sends its device events.
import Foundation

public enum Knobs {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var values: [String: Any] = [:]

    /// Every knob back to the device's own (a new mount), and the services' shared objects with them
    /// (UIPasteboard.general, GKLocalPlayer.local): a new mount is a fresh device.
    public static func reset() {
        lock.lock(); values = [:]; lock.unlock()
        Stub.statics.reset()
    }

    /// Knobs set, merged into those set before (an object's keys one by one).
    public static func set(_ knobs: [String: Any]) {
        lock.lock(); values = merge(values, knobs); lock.unlock()
    }

    /// What the knobs are now: the device as a request set it.
    public static var state: [String: Any] { lock.lock(); defer { lock.unlock() }; return values }

    /// The knob at a dotted path ("gameCenter.signedIn"), nil when no request set it.
    public static func value(_ path: String) -> Any? {
        lock.lock(); defer { lock.unlock() }
        var node: Any? = values
        for part in path.split(separator: ".") { node = (node as? [String: Any])?[String(part)] }
        return node
    }

    /// The knob, or `default` (the Simulator's answer the oracle measured) when it is not set.
    public static func value<T>(_ path: String, default fallback: T) -> T {
        if let v = value(path) as? T { return v }
        // JSON numbers arrive as Double or Int whatever Swift asks for.
        if T.self == Double.self, let n = value(path) as? Int { return Double(n) as! T }
        if T.self == Int.self, let n = value(path) as? Double { return Int(n) as! T }
        return fallback
    }

    private static func merge(_ a: [String: Any], _ b: [String: Any]) -> [String: Any] {
        var out = a
        for (k, v) in b {
            if let sub = v as? [String: Any], let old = out[k] as? [String: Any] { out[k] = merge(old, sub) } else { out[k] = v }
        }
        return out
    }
}

public enum Witnesses {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var events: [[String: Any]] = []

    /// What the app asked a service: a line of the device's "What happened" panel, as Android's
    /// `{kind: device, service, text, level}`.
    public static func record(_ service: String, _ text: String, level: String = "info") {
        lock.lock(); events.append(["kind": "device", "service": service, "text": text, "level": level]); lock.unlock()
    }

    /// The witnesses since the last answer, taken.
    public static func take() -> [[String: Any]] {
        lock.lock(); defer { events = []; lock.unlock() }
        return events
    }
}
