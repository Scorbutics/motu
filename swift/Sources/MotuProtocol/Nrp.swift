import Foundation

/// Native Renderer Protocol, v0: JSON text frames over one WebSocket, the same messages as the Android
/// renderer's (examples/android-hello/motu/android/src/dev/motu/android/Protocol.kt). The iOS renderer
/// answers the subset a settled lagoon uses:
///
///   lagoon → renderer   display {seq, width?, height?}             → settled {display}
///                       mount   {seq, slot, target, seed}          → settled | error
///                       keys    {seq, slot, values}                → settled | error
///                       input   {seq, slot, action:"tap", node? | text?} → event* then settled | error
///                       unmount {seq, slot}                        → settled {unmounted}
///   renderer → lagoon   settled {seq, slot, png, pngSha256, width, height, density, semantics, ms, inspect},
///                       event {seq, slot, name, detail[]}, error {seq, code, message}
///
/// Anything else (live frames, the app as a screen, the device) is answered with error code 1 and says
/// so: this renderer is a CI oracle, its frames are settled ones.
///
/// The one rule: every request is answered by exactly ONE settled or ONE error. Error codes keep motu's
/// exit semantics: 1 = contradicted, fix something; 2 = could not run, retry.
public enum Nrp {
    public static let version = 0

    public typealias Message = [String: Any]

    public static func parse(_ text: String) -> Message? {
        guard let data = text.data(using: .utf8) else { return nil }
        return (try? JSONSerialization.jsonObject(with: data)) as? Message
    }

    public static func text(_ message: Message) -> String {
        // JSON has no NaN nor infinity, and Foundation's writer raises (an exception `try?` does not
        // catch: the renderer would stop) on one. Each becomes null, and the message says where
        // (`nonFinite`, the paths): a measure the platform answered with no number is still a finding.
        var paths: [String] = []
        var clean = finite(message, at: "", into: &paths) as? Message ?? message
        if !paths.isEmpty { clean["nonFinite"] = paths }
        let data = (try? JSONSerialization.data(withJSONObject: clean, options: [.sortedKeys, .withoutEscapingSlashes])) ?? Data("{}".utf8)
        return String(decoding: data, as: UTF8.self)
    }

    /// `value` with every NaN and infinity replaced by null, their paths collected.
    static func finite(_ value: Any, at path: String, into paths: inout [String]) -> Any {
        switch value {
        case let d as Double where !d.isFinite: paths.append(path); return NSNull()
        case let f as Float where !f.isFinite: paths.append(path); return NSNull()
        case let m as [String: Any]:
            var out: [String: Any] = [:]
            for (k, v) in m { out[k] = finite(v, at: path.isEmpty ? k : "\(path).\(k)", into: &paths) }
            return out
        case let a as [Any]:
            return a.enumerated().map { finite($0.element, at: "\(path)[\($0.offset)]", into: &paths) }
        default: return value
        }
    }

    public static func event(seq: Int, slot: String, name: String, detail: [Any]) -> Message {
        ["type": "event", "seq": seq, "slot": slot, "name": name, "detail": Outputs.encode(detail)]
    }

    public static func error(seq: Int, code: Int, message: String) -> Message {
        ["type": "error", "seq": seq, "code": code, "message": message]
    }

    public static func errorFor(seq: Int, _ error: Error) -> Message {
        if let c = error as? Contradicted { return Nrp.error(seq: seq, code: 1, message: c.description) }
        return Nrp.error(seq: seq, code: 2, message: "\(error)")
    }
}

/// Every request a renderer answered, and what it answered, one JSON line each:
/// `{"conn": n, "request": {…}, "replies": [{…}, …]}`. A static lagoon is built from it: the same
/// requests, asked again by a page with no renderer behind it, get the same answers
/// (packages/native/src/recorded.ts).
public final class Recorder {
    private let handle: FileHandle?
    private let lock = NSLock()

    /// Appends to `path`, created if missing; nil records nothing.
    public init(path: String?) {
        guard let path, !path.isEmpty else { handle = nil; return }
        if !FileManager.default.fileExists(atPath: path) {
            FileManager.default.createFile(atPath: path, contents: nil)
        }
        handle = FileHandle(forWritingAtPath: path)
        handle?.seekToEndOfFile()
    }

    public var isRecording: Bool { handle != nil }

    public func record(conn: Int, request: Nrp.Message, replies: [Nrp.Message]) {
        guard let handle else { return }
        let line = Nrp.text(["conn": conn, "request": request, "replies": replies]) + "\n"
        lock.lock()
        defer { lock.unlock() }
        // At the end as it is NOW: the file may have been emptied since (a recorder restarted by hand).
        handle.seekToEndOfFile()
        handle.write(Data(line.utf8))
    }
}
