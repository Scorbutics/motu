import Foundation

/// OpenSwiftUI's own account of what it drew, per frame: with `OPENSWIFTUI_PRINT_TREE=1` the engine's
/// headless renderer prints the display list it settled on, as SwiftUI does with `SWIFTUI_PRINT_TREE`
/// (the iOS renderer keeps that one: ../../Sources/MotuRenderer/PrintTree.swift). Kept per frame, so the
/// two can be set side by side.
///
/// The engine prints on standard output. When the switch is on it goes through a pipe: everything read
/// is written on to where it went before (the log the readiness check reads), and kept since the
/// request being answered began. Standard error (the engine's warnings) is left alone.
enum PrintTree {
    static let isOn = ProcessInfo.processInfo.environment["OPENSWIFTUI_PRINT_TREE"].map { !$0.isEmpty && $0 != "0" } ?? false

    /// At most this much is kept per request.
    static let limit = 1 << 20

    // Shared with the reader thread, always under `lock`.
    private static let lock = NSCondition()
    nonisolated(unsafe) private static var buffer = Data()
    /// The last marker the reader passed, and the end of the last chunk (a marker split across two).
    nonisolated(unsafe) private static var passed = ""
    nonisolated(unsafe) private static var tail = ""
    nonisolated(unsafe) private static var started = false

    /// Routes standard output through the pipe. Once; does nothing when the switch is off.
    static func start() {
        guard isOn, !started else { return }
        started = true
        let pipe = Pipe()
        let console = dup(STDOUT_FILENO)
        setvbuf(stdout, nil, _IOLBF, 0)
        dup2(pipe.fileHandleForWriting.fileDescriptor, STDOUT_FILENO)
        let reader = pipe.fileHandleForReading
        Thread.detachNewThread {
            while true {
                let chunk = reader.availableData
                if chunk.isEmpty { break }
                chunk.withUnsafeBytes { raw in _ = write(console, raw.baseAddress, raw.count) }
                lock.lock()
                if buffer.count < limit { buffer.append(chunk.prefix(limit - buffer.count)) }
                let text = tail + String(decoding: chunk, as: UTF8.self)
                if let mark = text.components(separatedBy: "\n").last(where: { $0.hasPrefix("MOTU_PRINT_TREE_MARK ") }) { passed = mark }
                tail = String(text.suffix(96))
                lock.broadcast()
                lock.unlock()
            }
        }
    }

    /// Forgets what was printed before the request now being answered.
    static func reset() {
        guard isOn else { return }
        _ = take()
    }

    /// What the engine printed since `reset()`; nil when the switch is off, empty when nothing was.
    static func take() -> String? {
        guard isOn else { return nil }
        // A marker through the same pipe: once the reader has passed it, everything printed before is in.
        let marker = "MOTU_PRINT_TREE_MARK \(UUID().uuidString)"
        print(marker)
        fflush(stdout)
        lock.lock()
        let deadline = Date().addingTimeInterval(2)
        while passed != marker, lock.wait(until: deadline) {}
        let text = String(decoding: buffer, as: UTF8.self)
        buffer.removeAll(keepingCapacity: true)
        lock.unlock()
        // motu's own lines (the marker, Log.say) are not the engine's.
        return text.split(separator: "\n", omittingEmptySubsequences: false)
            .filter { !$0.hasPrefix("MOTU_") && !$0.hasPrefix("motu") }
            .joined(separator: "\n")
    }
}
