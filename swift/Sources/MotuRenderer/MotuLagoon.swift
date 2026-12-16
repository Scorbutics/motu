import MotuProtocol
import SwiftUI
import UIKit

/// The lagoon host's whole app: a stage the islands are mounted on, and the renderer listening for the
/// lagoon. The host app (motu/ios, generated around the app's registry) is just:
///
///     @main struct Lagoon: App { var body: some Scene { MotuLagoon(registry: motuRegistry, roots: motuRoots) } }
///
/// Environment (SIMCTL_CHILD_ when launched by simctl): MOTU_RENDERER_PORT (8787), MOTU_RECORD (a
/// file every answer is appended to, for a static lagoon), MOTU_XCODE (recorded with every frame).
public struct MotuLagoon: Scene {
    let registry: [String: MotuIsland]
    let roots: [String: MotuRoot]

    public init(registry: [String: MotuIsland], roots: [String: MotuRoot] = [:]) {
        self.registry = registry
        self.roots = roots
    }

    public var body: some Scene {
        WindowGroup {
            Stage(registry: registry, roots: roots).ignoresSafeArea()
        }
    }
}

private struct Stage: UIViewControllerRepresentable {
    let registry: [String: MotuIsland]
    let roots: [String: MotuRoot]
    func makeUIViewController(context: Context) -> StageController { StageController(registry: registry, roots: roots) }
    func updateUIViewController(_ controller: StageController, context: Context) {}
}

final class StageController: UIViewController {
    private let registry: [String: MotuIsland]
    private let roots: [String: MotuRoot]
    private var server: Server?
    private var renderer: Renderer?

    init(registry: [String: MotuIsland], roots: [String: MotuRoot]) {
        self.registry = registry
        self.roots = roots
        super.init(nibName: nil, bundle: nil)
    }

    required init?(coder: NSCoder) { fatalError("not from a storyboard") }

    override func viewDidAppear(_ animated: Bool) {
        super.viewDidAppear(animated)
        guard server == nil else { return }
        view.backgroundColor = .systemBackground
        // Settled frames: nothing animates between a request and its answer.
        UIView.setAnimationsEnabled(false)
        let env = ProcessInfo.processInfo.environment
        let port = UInt16(env["MOTU_RENDERER_PORT"] ?? "") ?? 8787
        let recorder = Recorder(path: env["MOTU_RECORD"])
        let renderer = Renderer(registry: registry, roots: roots, stage: self, recorder: recorder)
        self.renderer = renderer
        do {
            let server = try Server(port: port)
            server.onRequest = { conn, msg, send in
                DispatchQueue.main.async { renderer.enqueue(conn: conn, msg: msg, send: send) }
            }
            server.onReady = { port in
                Log.say("MOTU_RENDERER_READY port=\(port) islands=\(self.registry.count) roots=\(self.roots.count)\(recorder.isRecording ? " recording" : "")")
            }
            server.start()
            self.server = server
        } catch {
            Log.say("MOTU_RENDERER_FAILED \(error)")
            exit(2)
        }
    }
}
