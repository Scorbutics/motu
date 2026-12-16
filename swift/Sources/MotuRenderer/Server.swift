import Foundation
import MotuProtocol
import Network

/// The WebSocket the lagoon talks to: on 127.0.0.1 only (the Simulator shares the Mac's loopback, so a
/// lagoon, a check or the CI recorder on the same machine reaches it). Each text frame is one request;
/// requests are handed, in the order they came, to `onRequest`, which answers through the given reply.
final class Server {
    private let listener: NWListener
    private let queue = DispatchQueue(label: "motu.nrp")
    private var next = 0
    var onRequest: ((_ conn: Int, _ message: Nrp.Message, _ send: @escaping (Nrp.Message) -> Void) -> Void)?
    var onReady: ((UInt16) -> Void)?

    init(port: UInt16) throws {
        let ws = NWProtocolWebSocket.Options()
        ws.autoReplyPing = true
        ws.maximumMessageSize = 64 << 20
        let params = NWParameters.tcp
        params.defaultProtocolStack.applicationProtocols.insert(ws, at: 0)
        params.requiredLocalEndpoint = NWEndpoint.hostPort(host: "127.0.0.1", port: NWEndpoint.Port(rawValue: port)!)
        params.allowLocalEndpointReuse = true
        listener = try NWListener(using: params)
    }

    func start() {
        listener.stateUpdateHandler = { [weak self] state in
            switch state {
            case .ready: self?.onReady?(self?.listener.port?.rawValue ?? 0)
            case .failed(let error): Log.say("MOTU_RENDERER_FAILED \(error)"); exit(2)
            default: break
            }
        }
        listener.newConnectionHandler = { [weak self] conn in self?.accept(conn) }
        listener.start(queue: queue)
    }

    private func accept(_ conn: NWConnection) {
        next += 1
        let id = next
        conn.start(queue: queue)
        receive(conn, id)
    }

    private func receive(_ conn: NWConnection, _ id: Int) {
        conn.receiveMessage { [weak self] data, context, _, error in
            guard let self else { return }
            if error != nil { conn.cancel(); return }
            let meta = context?.protocolMetadata(definition: NWProtocolWebSocket.definition) as? NWProtocolWebSocket.Metadata
            if meta?.opcode == .close { conn.cancel(); return }
            if let data, meta?.opcode == .text, let msg = Nrp.parse(String(decoding: data, as: UTF8.self)) {
                self.onRequest?(id, msg) { reply in self.send(reply, on: conn) }
            }
            self.receive(conn, id)
        }
    }

    private func send(_ message: Nrp.Message, on conn: NWConnection) {
        let meta = NWProtocolWebSocket.Metadata(opcode: .text)
        let context = NWConnection.ContentContext(identifier: "nrp", metadata: [meta])
        conn.send(content: Data(Nrp.text(message).utf8), contentContext: context, isComplete: true, completion: .idempotent)
    }
}

enum Log {
    /// One line on the app's stdout, which `simctl launch --console-pty` hands to run-renderer.sh.
    static func say(_ line: String) {
        FileHandle.standardOutput.write(Data((line + "\n").utf8))
    }
}
