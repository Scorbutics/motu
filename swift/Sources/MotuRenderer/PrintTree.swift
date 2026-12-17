import Foundation

/// SwiftUI's own account of what it drew, per frame: with `SWIFTUI_PRINT_TREE=1` in its environment
/// SwiftUI prints its display list as it updates it. The oracle keeps it, so a frame's display list
/// can be set beside the one OpenSwiftUI prints for the same island (`OPENSWIFTUI_PRINT_TREE`).
///
/// SwiftUI writes to the process's standard output and error. When the switch is on, both go
/// through a pipe: everything read is written on to where they went before (the console the CI log
/// and the readiness check read), and kept since the request being answered began, so a settled
/// answer carries what SwiftUI printed while it settled.
enum PrintTree {
    /// Whether SwiftUI was asked to print (the switch is SwiftUI's own; motu only listens).
    static let isOn = ProcessInfo.processInfo.environment["SWIFTUI_PRINT_TREE"].map { !$0.isEmpty && $0 != "0" } ?? false

    /// At most this much is kept per request: a long-settling animation prints a tree per update.
    static let limit = 1 << 20

    // Shared with the reader thread, always under `lock`.
    private static let lock = NSLock()
    nonisolated(unsafe) private static var buffer = Data()
    nonisolated(unsafe) private static var started = false

    /// Routes standard output and error through the pipe. Once; does nothing when the switch is off.
    static func start() {
        guard isOn, !started else { return }
        started = true
        let pipe = Pipe()
        let console = dup(STDOUT_FILENO)
        setvbuf(stdout, nil, _IOLBF, 0)
        setvbuf(stderr, nil, _IONBF, 0)
        dup2(pipe.fileHandleForWriting.fileDescriptor, STDOUT_FILENO)
        dup2(pipe.fileHandleForWriting.fileDescriptor, STDERR_FILENO)
        let reader = pipe.fileHandleForReading
        Thread.detachNewThread {
            while true {
                let chunk = reader.availableData
                if chunk.isEmpty { break }
                chunk.withUnsafeBytes { raw in _ = write(console, raw.baseAddress, raw.count) }
                lock.lock()
                if buffer.count < limit { buffer.append(chunk.prefix(limit - buffer.count)) }
                lock.unlock()
            }
        }
    }

    private static func drain() -> String {
        lock.lock(); defer { lock.unlock() }
        let text = String(decoding: buffer, as: UTF8.self)
        buffer.removeAll(keepingCapacity: true)
        return text
    }

    /// Forgets what was printed before the request now being answered.
    static func reset() {
        guard isOn else { return }
        fflush(stdout)
        lock.lock(); buffer.removeAll(keepingCapacity: true); lock.unlock()
    }

    /// What SwiftUI printed since `reset()`, once the pipe has been read to here; nil when the
    /// switch is off, empty when SwiftUI printed nothing.
    static func take() async -> String? {
        guard isOn else { return nil }
        fflush(stdout)
        // The reader thread copies the pipe as it fills; give it the moment to reach the end.
        try? await Task.sleep(nanoseconds: 30_000_000)
        let text = drain()
        // motu's own lines (Log.say, the lab font's log) are not SwiftUI's.
        return text.split(separator: "\n", omittingEmptySubsequences: false)
            .filter { !$0.hasPrefix("MOTU_") && !$0.hasPrefix("motu") }
            .joined(separator: "\n")
    }
}
