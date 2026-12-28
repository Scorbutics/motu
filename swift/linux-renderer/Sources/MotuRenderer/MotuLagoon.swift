import Foundation
import MotuProtocol

/// The lagoon host on Linux: the app's islands, rendered by OpenSwiftUI for the lagoon. The host
/// (motu/linux, around the same generated registry as the iOS host) is just:
///
///     MotuLagoon(registry: motuRegistry, roots: motuRoots).run()
///
/// Environment: MOTU_RENDERER_PORT (8787), MOTU_RENDERER_ORIGINS (the pages that may drive it),
/// MOTU_RECORD (a file every answer is appended to, for a static lagoon), OPENSWIFTUI_FONT (the font
/// file text is measured and drawn with).
public struct MotuLagoon {
    let registry: [String: MotuIsland]
    let roots: [String: MotuRoot]

    public init(registry: [String: MotuIsland], roots: [String: MotuRoot] = [:]) {
        self.registry = registry
        self.roots = roots
    }

    /// Serves until a `shutdown` request (or the process is stopped). Requests from every connection
    /// are answered one at a time, in the order they came, on this (the main) thread: the engine's
    /// view graphs are not shared between threads.
    public func run() -> Never {
        PrintTree.start()
        let env = ProcessInfo.processInfo.environment
        if let out = env["MOTU_BENCH"], !out.isEmpty {
            Bench.run(out: out, registry: registry)
        }
        let port = UInt16(env["MOTU_RENDERER_PORT"] ?? "") ?? 8787
        let origins = (env["MOTU_RENDERER_ORIGINS"] ?? "").split(separator: ",").map { $0.trimmingCharacters(in: .whitespaces) }.filter { !$0.isEmpty }
        let recorder = Recorder(path: env["MOTU_RECORD"])
        let renderer = Renderer(registry: registry, roots: roots, recorder: recorder)
        let queue = RequestQueue()
        do {
            let server = try Server(port: port, origins: origins)
            server.onRequest = { conn, msg, peer in queue.put((conn, msg, peer)) }
            server.onClose = { conn in queue.put((conn, ["type": "closed"], nil)) }
            server.start()
            Log.say("MOTU_RENDERER_READY port=\(server.port) islands=\(registry.count) roots=\(roots.count) engine=openswiftui backend=\(Backend.current.rawValue)\(recorder.isRecording ? " recording" : "")")
        } catch {
            Log.say("MOTU_RENDERER_FAILED \(error)")
            exit(2)
        }
        // The main thread: requests in order and, while a page streams, live frames between them. Live,
        // the main queue is drained too, so what the app posts there (a `.task`, `Task.sleep`'s
        // continuation) runs as on a device; settled frames are as before, nothing of it run.
        while true {
            if renderer.isStreaming { _ = RunLoop.main.run(mode: .default, before: Date()) }
            if let (conn, msg, peer) = queue.take(within: renderer.liveWait()) {
                renderer.answer(conn: conn, msg, peer: peer)
            } else {
                renderer.liveTick()
            }
        }
    }
}

/// Requests waiting for the main thread.
final class RequestQueue {
    /// A request, and where it answers; no peer for what the server itself says (a connection closed).
    typealias Request = (conn: Int, msg: Nrp.Message, peer: Peer?)
    private var items: [Request] = []
    private let condition = NSCondition()

    func put(_ r: Request) {
        condition.lock()
        items.append(r)
        condition.signal()
        condition.unlock()
    }

    /// The next request, waiting `seconds` at most (nil: as long as it takes); nil when none came.
    func take(within seconds: Double?) -> Request? {
        condition.lock()
        defer { condition.unlock() }
        if let seconds {
            let deadline = Date(timeIntervalSinceNow: max(seconds, 0))
            while items.isEmpty { if !condition.wait(until: deadline) { break } }
        } else {
            while items.isEmpty { condition.wait() }
        }
        return items.isEmpty ? nil : items.removeFirst()
    }
}
