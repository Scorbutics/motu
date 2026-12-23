// What a loader of files and images asks of iOS's Foundation and Dispatch, and Linux's have not.
import Foundation
#if !os(WASI)
import Dispatch
import FoundationNetworking

extension URLSessionTask {
    /// Data arrives as it comes: the only way here.
    public var prefersIncrementalDelivery: Bool { get { true } set {} }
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
