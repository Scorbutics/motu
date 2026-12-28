// What a loader of files and images asks of iOS's Foundation and Dispatch, and Linux's have not.
import Foundation
#if !os(WASI)
import Dispatch
import FoundationNetworking

extension URLSessionTask {
    /// Data arrives as it comes: the only way here.
    public var prefersIncrementalDelivery: Bool { get { true } set {} }
}
/// What a server sends, byte by byte as it comes.
extension URLSession {
    public struct AsyncBytes: AsyncSequence, Sendable {
        public typealias Element = UInt8
        let chunks: AsyncThrowingStream<Data, any Error>
        public let task: URLSessionDataTask

        public struct AsyncIterator: AsyncIteratorProtocol {
            var chunks: AsyncThrowingStream<Data, any Error>.Iterator
            var chunk = Data(), next = 0
            public mutating func next() async throws -> UInt8? {
                while next == chunk.count {
                    guard let more = try await chunks.next() else { return nil }
                    chunk = Data(more); next = 0
                }
                defer { next += 1 }
                return chunk[chunk.startIndex + next]
            }
        }
        public func makeAsyncIterator() -> AsyncIterator { AsyncIterator(chunks: chunks.makeAsyncIterator()) }
        /// Its lines, without what ends them, empty ones left out.
        public var lines: AsyncLines { AsyncLines(bytes: self) }
    }

    public struct AsyncLines: AsyncSequence, Sendable {
        public typealias Element = String
        let bytes: AsyncBytes
        public struct AsyncIterator: AsyncIteratorProtocol {
            var bytes: AsyncBytes.AsyncIterator
            public mutating func next() async throws -> String? {
                var line: [UInt8] = []
                while let byte = try await bytes.next() {
                    if byte != 10, byte != 13 { line.append(byte); continue }
                    if !line.isEmpty { return String(decoding: line, as: UTF8.self) }
                }
                return line.isEmpty ? nil : String(decoding: line, as: UTF8.self)
            }
        }
        public func makeAsyncIterator() -> AsyncIterator { AsyncIterator(bytes: bytes.makeAsyncIterator()) }
    }

    public func bytes(from url: URL, delegate: (any URLSessionTaskDelegate)? = nil) async throws -> (AsyncBytes, URLResponse) {
        try await bytes(for: URLRequest(url: url), delegate: delegate)
    }
    /// Returns once the server has answered, before what it sends has come. The request goes through a session of its
    /// own, made as this one is: this one's delegate is not told of it.
    public func bytes(for request: URLRequest, delegate: (any URLSessionTaskDelegate)? = nil) async throws -> (AsyncBytes, URLResponse) {
        let (chunks, sink) = AsyncThrowingStream<Data, any Error>.makeStream()
        let receiver = BytesReceiver(sink)
        let session = URLSession(configuration: configuration, delegate: receiver, delegateQueue: nil)
        let task = session.dataTask(with: request)
        sink.onTermination = { _ in task.cancel(); session.finishTasksAndInvalidate() }
        let response = try await withTaskCancellationHandler {
            try await withCheckedThrowingContinuation { receiver.wait($0); task.resume() }
        } onCancel: { task.cancel() }
        return (AsyncBytes(chunks: chunks, task: task), response)
    }
}
private final class BytesReceiver: NSObject, URLSessionDataDelegate, @unchecked Sendable {
    private let sink: AsyncThrowingStream<Data, any Error>.Continuation
    private let lock = NSLock()
    private var waiting: CheckedContinuation<URLResponse, any Error>?
    init(_ sink: AsyncThrowingStream<Data, any Error>.Continuation) { self.sink = sink }
    func wait(_ continuation: CheckedContinuation<URLResponse, any Error>) { lock.withLock { waiting = continuation } }
    private func answer(_ result: Result<URLResponse, any Error>) {
        lock.withLock { () -> CheckedContinuation<URLResponse, any Error>? in defer { waiting = nil }; return waiting }?.resume(with: result)
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive response: URLResponse, completionHandler: @escaping (URLSession.ResponseDisposition) -> Void) {
        answer(.success(response)); completionHandler(.allow)
    }
    func urlSession(_ session: URLSession, dataTask: URLSessionDataTask, didReceive data: Data) { sink.yield(data) }
    func urlSession(_ session: URLSession, task: URLSessionTask, didCompleteWithError error: (any Error)?) {
        answer(.failure(error ?? URLError(.badServerResponse))); sink.finish(throwing: error)
    }
}
/// Optional on iOS: never called by Linux's sessions.
extension URLSessionTaskDelegate {
    public func urlSession(_ session: URLSession, didCreateTask task: URLSessionTask) {}
    public func urlSession(_ session: URLSession, taskIsWaitingForConnectivity task: URLSessionTask) {}
}
extension URLError.Code {
    /// Every number is a code on iOS; one Linux has no name for is unknown.
    @_disfavoredOverload public init(rawValue: Int) { let known: URLError.Code? = Self(rawValue: rawValue); self = known ?? .unknown }
}

/// The system's word that memory is short: never said here.
public protocol DispatchSourceMemoryPressure: DispatchSourceProtocol {
    var data: DispatchSource.MemoryPressureEvent { get }
    var mask: DispatchSource.MemoryPressureEvent { get }
}
extension DispatchSource {
    public struct MemoryPressureEvent: OptionSet, Sendable {
        public let rawValue: UInt
        public init(rawValue: UInt) { self.rawValue = rawValue }
        public static let normal = Self(rawValue: 1), warning = Self(rawValue: 2), critical = Self(rawValue: 4), all: Self = [.normal, .warning, .critical]
    }
    public class func makeMemoryPressureSource(eventMask: MemoryPressureEvent, queue: DispatchQueue? = nil) -> any DispatchSourceMemoryPressure { makeUserDataAddSource(queue: queue) as! DispatchSource }
}
extension DispatchSource: DispatchSourceMemoryPressure {
    public var data: MemoryPressureEvent { [] }
    public var mask: MemoryPressureEvent { .all }
}

#endif

// MARK: - Compression

extension NSData {
    public enum CompressionAlgorithm: Int, Sendable { case lzfse = 0, lz4, lzma, zlib }
    private static let unsupported = CocoaError.Code(rawValue: 5376), damaged = CocoaError.Code(rawValue: 5377)

    /// STORED, NOT MADE SMALLER: LZFSE and LZ4 streams may hold blocks as they are (`bvx-`, `bv4-`: magic, size,
    /// bytes; then the end's magic), which any reader takes. The others are refused.
    public func compressed(using algorithm: CompressionAlgorithm) throws -> NSData {
        guard algorithm == .lzfse || algorithm == .lz4 else { throw CocoaError(Self.unsupported) }
        let family = algorithm == .lzfse ? "bvx" : "bv4", bytes = self as Data
        var out = Data()
        var at = bytes.startIndex
        while at < bytes.endIndex {
            let part = bytes[at ..< Swift.min(at + 1 << 30, bytes.endIndex)]
            out += Data((family + "-").utf8); withUnsafeBytes(of: UInt32(part.count).littleEndian) { out.append(contentsOf: $0) }; out += part
            at = part.endIndex
        }
        return (out + Data((family + "$").utf8)) as NSData
    }
    /// Reads streams of stored blocks, as `compressed` writes; one a device compressed is refused.
    public func decompressed(using algorithm: CompressionAlgorithm) throws -> NSData {
        guard algorithm == .lzfse || algorithm == .lz4 else { throw CocoaError(Self.unsupported) }
        let family = algorithm == .lzfse ? "bvx" : "bv4", bytes = Data(self as Data)
        var out = Data(), at = 0
        while at + 4 <= bytes.count {
            let magic = String(decoding: bytes[at ..< at + 4], as: UTF8.self); at += 4
            if magic == family + "$" { return out as NSData }
            guard magic == family + "-", at + 4 <= bytes.count else { throw CocoaError(magic.hasPrefix(family) ? Self.unsupported : Self.damaged) }
            let size = bytes[at ..< at + 4].reversed().reduce(0) { $0 << 8 | Int($1) }; at += 4
            guard at + size <= bytes.count else { break }
            out += bytes[at ..< at + size]; at += size
        }
        throw CocoaError(Self.damaged)
    }
}
