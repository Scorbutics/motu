#if canImport(Glibc)
import Glibc
#elseif canImport(Musl)
import Musl
#endif
import Foundation
import MotuProtocol
import MotuRaster

/// The WebSocket the lagoon talks to, on 127.0.0.1 only, over POSIX sockets: one thread accepts, one
/// thread per connection reads its frames. Each text message is one request, handed to `onRequest`
/// with the connection's own reply.
///
/// WHICH PAGES may drive it: MOTU_RENDERER_ORIGINS (set by `motu renderer`), as the Android renderer.
/// A renderer on a person's computer is reachable by every site their browser opens, so a page from
/// an origin not in the list is refused at the handshake. A client that sends no Origin is not a
/// browser (a check, the CI recorder) and is let in; `localhost` admits any page served from this
/// machine; an empty list admits any page.
final class Server {
    private let fd: Int32
    private let origins: [String]
    private let lock = NSLock()
    private var next = 0
    let port: UInt16
    var onRequest: ((_ conn: Int, _ message: Nrp.Message, _ peer: Peer) -> Void)?
    /// A connection closed: what it held (a live stream) goes.
    var onClose: ((_ conn: Int) -> Void)?

    init(port: UInt16, origins: [String]) throws {
        self.origins = origins
        let fd = socket(AF_INET, Int32(SOCK_STREAM.rawValue), 0)
        self.fd = fd
        guard fd >= 0 else { throw Failure("socket: \(String(cString: strerror(errno)))") }
        var yes: Int32 = 1
        setsockopt(fd, SOL_SOCKET, SO_REUSEADDR, &yes, socklen_t(MemoryLayout<Int32>.size))
        var address = sockaddr_in()
        address.sin_family = sa_family_t(AF_INET)
        address.sin_port = port.bigEndian
        address.sin_addr.s_addr = inet_addr("127.0.0.1")
        let bound = withUnsafePointer(to: &address) {
            $0.withMemoryRebound(to: sockaddr.self, capacity: 1) { bind(fd, $0, socklen_t(MemoryLayout<sockaddr_in>.size)) }
        }
        guard bound == 0 else { throw Failure("port \(port) on 127.0.0.1: \(String(cString: strerror(errno)))") }
        guard listen(fd, 16) == 0 else { throw Failure("listen: \(String(cString: strerror(errno)))") }
        self.port = port
    }

    func start() {
        let thread = Thread { [self] in
            while true {
                let client = accept(fd, nil, nil)
                if client < 0 { continue }
                lock.lock()
                next += 1
                let id = next
                lock.unlock()
                let connection = Thread { [self] in serve(Connection(fd: client), id) }
                connection.stackSize = 1 << 20
                connection.start()
            }
        }
        thread.start()
    }

    private func serve(_ conn: Connection, _ id: Int) {
        defer { conn.close() }
        guard let request = conn.readHead() else { return }
        let headers = Self.headers(request)
        guard let key = headers["sec-websocket-key"] else {
            conn.write(Array("HTTP/1.1 426 Upgrade Required\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".utf8))
            return
        }
        let origin = headers["origin"] ?? ""
        guard originAllowed(origin) else {
            Log.err("motu renderer: refused a page from \(origin) (not in MOTU_RENDERER_ORIGINS)")
            conn.write(Array("HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\nConnection: close\r\n\r\n".utf8))
            return
        }
        let accept = Data(Hash.sha1(Array((key + "258EAFA5-E914-47DA-95CA-C5AB0DC85B11").utf8))).base64EncodedString()
        conn.write(Array("HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: \(accept)\r\n\r\n".utf8))
        let peer = Peer(conn)
        defer { onClose?(id) }
        var message: [UInt8] = []
        while let frame = conn.readFrame() {
            switch frame.opcode {
            case 0x1, 0x0:
                message += frame.payload
                guard frame.fin else { continue }
                defer { message = [] }
                if let msg = Nrp.parse(String(decoding: message, as: UTF8.self)) {
                    onRequest?(id, msg, peer)
                }
            case 0x8:
                conn.send(opcode: 0x8, frame.payload.prefix(2).map { $0 })
                return
            case 0x9:
                conn.send(opcode: 0xA, frame.payload)
            default:
                continue
            }
        }
    }

    func originAllowed(_ origin: String) -> Bool {
        if origins.isEmpty || origin.isEmpty { return true }
        if origins.contains("localhost"),
           origin.range(of: #"^https?://(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$"#, options: .regularExpression) != nil {
            return true
        }
        return origins.contains(String(origin.reversed().drop { $0 == "/" }.reversed()))
    }

    private static func headers(_ head: String) -> [String: String] {
        var out: [String: String] = [:]
        for line in head.split(separator: "\r\n").dropFirst() {
            guard let colon = line.firstIndex(of: ":") else { continue }
            out[line[..<colon].trimmingCharacters(in: .whitespaces).lowercased()] = line[line.index(after: colon)...].trimmingCharacters(in: .whitespaces)
        }
        return out
    }

    struct Failure: Error, CustomStringConvertible {
        let description: String
        init(_ d: String) { description = d }
    }
}

/// What a request answers through: its connection's text replies and, live, its binary frames.
final class Peer: @unchecked Sendable {
    fileprivate let conn: Connection
    fileprivate init(_ conn: Connection) { self.conn = conn }

    func send(_ message: Nrp.Message) { conn.send(text: Nrp.text(message)) }

    func send(binary bytes: [UInt8]) { conn.send(opcode: 0x2, bytes) }
}

/// One client: buffered reads, whole writes (one writer at a time).
fileprivate final class Connection {
    let fd: Int32
    private var buffer: [UInt8] = []
    private let writeLock = NSLock()

    init(fd: Int32) { self.fd = fd }

    func close() {
        shutdown(fd, Int32(SHUT_RDWR))
        Glibc.close(fd)
    }

    /// The HTTP request head, up to its blank line.
    func readHead() -> String? {
        while true {
            if let end = find([13, 10, 13, 10]) {
                let head = String(decoding: buffer[..<end], as: UTF8.self)
                buffer.removeFirst(end + 4)
                return head
            }
            if buffer.count > 64 << 10 || !fill() { return nil }
        }
    }

    func readFrame() -> (fin: Bool, opcode: UInt8, payload: [UInt8])? {
        guard let h = read(2) else { return nil }
        var length = Int(h[1] & 0x7F)
        if length == 126 {
            guard let b = read(2) else { return nil }
            length = Int(b[0]) << 8 | Int(b[1])
        } else if length == 127 {
            guard let b = read(8) else { return nil }
            length = b.reduce(0) { $0 << 8 | Int($1) }
        }
        guard length <= 64 << 20 else { return nil }
        let mask = h[1] & 0x80 != 0 ? read(4) : nil
        guard var payload = read(length) else { return nil }
        if let mask { for i in payload.indices { payload[i] ^= mask[i % 4] } }
        return (h[0] & 0x80 != 0, h[0] & 0x0F, payload)
    }

    func send(text: String) { send(opcode: 0x1, Array(text.utf8)) }

    func send(opcode: UInt8, _ payload: [UInt8]) {
        var frame: [UInt8] = [0x80 | opcode]
        if payload.count < 126 {
            frame.append(UInt8(payload.count))
        } else if payload.count < 1 << 16 {
            frame += [126, UInt8(payload.count >> 8), UInt8(payload.count & 0xFF)]
        } else {
            frame.append(127)
            for i in (0..<8).reversed() { frame.append(UInt8(truncatingIfNeeded: payload.count >> (i * 8))) }
        }
        frame += payload
        write(frame)
    }

    func write(_ bytes: [UInt8]) {
        writeLock.lock()
        defer { writeLock.unlock() }
        var sent = 0
        bytes.withUnsafeBytes { raw in
            while sent < raw.count {
                let n = Glibc.send(fd, raw.baseAddress! + sent, raw.count - sent, Int32(MSG_NOSIGNAL))
                if n < 0 { if errno == EINTR { continue }; return }
                sent += n
            }
        }
    }

    private func read(_ n: Int) -> [UInt8]? {
        while buffer.count < n { if !fill() { return nil } }
        let out = Array(buffer[..<n])
        buffer.removeFirst(n)
        return out
    }

    private func fill() -> Bool {
        var chunk = [UInt8](repeating: 0, count: 64 << 10)
        while true {
            let n = recv(fd, &chunk, chunk.count, 0)
            if n < 0, errno == EINTR { continue }
            guard n > 0 else { return false }
            buffer += chunk[..<n]
            return true
        }
    }

    private func find(_ needle: [UInt8]) -> Int? {
        guard buffer.count >= needle.count else { return nil }
        for i in 0...(buffer.count - needle.count) where buffer[i] == needle[0] && Array(buffer[i..<i + needle.count]) == needle {
            return i
        }
        return nil
    }
}

enum Log {
    /// One line on stdout, which run-renderer.sh and `motu renderer` read (MOTU_RENDERER_READY).
    static func say(_ line: String) {
        FileHandle.standardOutput.write(Data((line + "\n").utf8))
    }

    static func err(_ line: String) {
        FileHandle.standardError.write(Data((line + "\n").utf8))
    }
}
