// Compression, over the system's zlib: DEFLATE (RFC 1951), which is what COMPRESSION_ZLIB means, both ways. The other
// algorithms are not here: a buffer of one answers 0 and a stream COMPRESSION_STATUS_ERROR, as Apple's do when they fail.
@_implementationOnly import CMotuZ
public import Foundation

public struct compression_algorithm: RawRepresentable, Hashable, Sendable { public var rawValue: UInt32; public init(rawValue: UInt32) { self.rawValue = rawValue }; public init(_ rawValue: UInt32) { self.rawValue = rawValue } }
public struct compression_stream_operation: RawRepresentable, Hashable, Sendable { public var rawValue: UInt32; public init(rawValue: UInt32) { self.rawValue = rawValue }; public init(_ rawValue: UInt32) { self.rawValue = rawValue } }
public struct compression_stream_flags: RawRepresentable, Hashable, Sendable { public var rawValue: UInt32; public init(rawValue: UInt32) { self.rawValue = rawValue }; public init(_ rawValue: UInt32) { self.rawValue = rawValue } }
public struct compression_status: RawRepresentable, Hashable, Sendable { public var rawValue: Int32; public init(rawValue: Int32) { self.rawValue = rawValue }; public init(_ rawValue: Int32) { self.rawValue = rawValue } }

public let COMPRESSION_LZ4 = compression_algorithm(0x100), COMPRESSION_LZ4_RAW = compression_algorithm(0x101)
public let COMPRESSION_ZLIB = compression_algorithm(0x205), COMPRESSION_LZMA = compression_algorithm(0x306)
public let COMPRESSION_LZFSE = compression_algorithm(0x801), COMPRESSION_BROTLI = compression_algorithm(0xB02)
public let COMPRESSION_STREAM_ENCODE = compression_stream_operation(0), COMPRESSION_STREAM_DECODE = compression_stream_operation(1)
public let COMPRESSION_STREAM_FINALIZE = compression_stream_flags(1)
public let COMPRESSION_STATUS_OK = compression_status(0), COMPRESSION_STATUS_ERROR = compression_status(-1), COMPRESSION_STATUS_END = compression_status(1)

public struct compression_stream {
    public var dst_ptr: UnsafeMutablePointer<UInt8>, dst_size: Int
    public var src_ptr: UnsafePointer<UInt8>, src_size: Int
    public var state: UnsafeMutableRawPointer?
    public init(dst_ptr: UnsafeMutablePointer<UInt8>, dst_size: Int, src_ptr: UnsafePointer<UInt8>, src_size: Int, state: UnsafeMutableRawPointer?) {
        self.dst_ptr = dst_ptr; self.dst_size = dst_size; self.src_ptr = src_ptr; self.src_size = src_size; self.state = state
    }
}

private struct Work { var z = z_stream(); let encodes: Bool }

@discardableResult public func compression_stream_init(_ stream: UnsafeMutablePointer<compression_stream>, _ operation: compression_stream_operation, _ algorithm: compression_algorithm) -> compression_status {
    // The stream's other fields may be memory never written yet: the state alone is set.
    stream.pointer(to: \.state)!.initialize(to: nil)
    guard algorithm == COMPRESSION_ZLIB else { return COMPRESSION_STATUS_ERROR }
    let work = UnsafeMutablePointer<Work>.allocate(capacity: 1)
    work.initialize(to: Work(encodes: operation == COMPRESSION_STREAM_ENCODE))
    guard (work.pointee.encodes ? motu_deflate_start(&work.pointee.z) : motu_inflate_start(&work.pointee.z)) == Z_OK else { work.deallocate(); return COMPRESSION_STATUS_ERROR }
    stream.pointee.state = UnsafeMutableRawPointer(work)
    return COMPRESSION_STATUS_OK
}

@discardableResult public func compression_stream_process(_ stream: UnsafeMutablePointer<compression_stream>, _ flags: Int32) -> compression_status {
    guard let work = stream.pointee.state?.assumingMemoryBound(to: Work.self) else { return COMPRESSION_STATUS_ERROR }
    let last = flags & Int32(COMPRESSION_STREAM_FINALIZE.rawValue) != 0, limit = Int(UInt32.max)
    while true {
        let given = min(stream.pointee.src_size, limit), room = min(stream.pointee.dst_size, limit)
        work.pointee.z.next_in = UnsafeMutablePointer(mutating: stream.pointee.src_ptr); work.pointee.z.avail_in = UInt32(given)
        work.pointee.z.next_out = stream.pointee.dst_ptr; work.pointee.z.avail_out = UInt32(room)
        let whole = given == stream.pointee.src_size
        let answer = work.pointee.encodes ? deflate(&work.pointee.z, last && whole ? Z_FINISH : Z_NO_FLUSH) : inflate(&work.pointee.z, Z_NO_FLUSH)
        let read = given - Int(work.pointee.z.avail_in), written = room - Int(work.pointee.z.avail_out)
        stream.pointee.src_ptr += read; stream.pointee.src_size -= read
        stream.pointee.dst_ptr += written; stream.pointee.dst_size -= written
        if answer == Z_STREAM_END { return COMPRESSION_STATUS_END }
        if answer == Z_BUF_ERROR { return !work.pointee.encodes && last && stream.pointee.src_size == 0 && stream.pointee.dst_size > 0 ? COMPRESSION_STATUS_ERROR : COMPRESSION_STATUS_OK }
        if answer != Z_OK { return COMPRESSION_STATUS_ERROR }
        if stream.pointee.dst_size == 0 || (stream.pointee.src_size == 0 && !(last && work.pointee.encodes)) || read + written == 0 { return COMPRESSION_STATUS_OK }
    }
}

@discardableResult public func compression_stream_destroy(_ stream: UnsafeMutablePointer<compression_stream>) -> compression_status {
    guard let work = stream.pointee.state?.assumingMemoryBound(to: Work.self) else { return COMPRESSION_STATUS_ERROR }
    _ = work.pointee.encodes ? deflateEnd(&work.pointee.z) : inflateEnd(&work.pointee.z)
    work.deinitialize(count: 1); work.deallocate()
    stream.pointee.state = nil
    return COMPRESSION_STATUS_OK
}

public func compression_encode_scratch_buffer_size(_ algorithm: compression_algorithm) -> Int { 0 }
public func compression_decode_scratch_buffer_size(_ algorithm: compression_algorithm) -> Int { 0 }

private func whole(_ operation: compression_stream_operation, _ dst: UnsafeMutablePointer<UInt8>, _ dstSize: Int, _ src: UnsafePointer<UInt8>, _ srcSize: Int, _ algorithm: compression_algorithm) -> Int {
    var stream = compression_stream(dst_ptr: dst, dst_size: dstSize, src_ptr: src, src_size: srcSize, state: nil)
    guard compression_stream_init(&stream, operation, algorithm) == COMPRESSION_STATUS_OK else { return 0 }
    defer { compression_stream_destroy(&stream) }
    stream.dst_ptr = dst; stream.dst_size = dstSize; stream.src_ptr = src; stream.src_size = srcSize
    let status = compression_stream_process(&stream, 1)
    // One that does not fit is no output when it is made, and what fits when it is read.
    return status == COMPRESSION_STATUS_END || (status == COMPRESSION_STATUS_OK && operation == COMPRESSION_STREAM_DECODE) ? dstSize - stream.dst_size : 0
}
public func compression_encode_buffer(_ dst_buffer: UnsafeMutablePointer<UInt8>, _ dst_size: Int, _ src_buffer: UnsafePointer<UInt8>, _ src_size: Int, _ scratch_buffer: UnsafeMutableRawPointer?, _ algorithm: compression_algorithm) -> Int {
    whole(COMPRESSION_STREAM_ENCODE, dst_buffer, dst_size, src_buffer, src_size, algorithm)
}
public func compression_decode_buffer(_ dst_buffer: UnsafeMutablePointer<UInt8>, _ dst_size: Int, _ src_buffer: UnsafePointer<UInt8>, _ src_size: Int, _ scratch_buffer: UnsafeMutableRawPointer?, _ algorithm: compression_algorithm) -> Int {
    whole(COMPRESSION_STREAM_DECODE, dst_buffer, dst_size, src_buffer, src_size, algorithm)
}

// MARK: - Filters

public enum FilterOperation: Sendable { case compress, decompress }
public enum FilterError: Error, Sendable { case invalidState, invalidData }
public enum Algorithm: CaseIterable, Sendable {
    case lzfse, zlib, lz4, lzma, brotli
    public var rawValue: compression_algorithm {
        switch self { case .lzfse: COMPRESSION_LZFSE; case .zlib: COMPRESSION_ZLIB; case .lz4: COMPRESSION_LZ4; case .lzma: COMPRESSION_LZMA; case .brotli: COMPRESSION_BROTLI }
    }
}

public final class OutputFilter {
    private var stream = compression_stream(dst_ptr: UnsafeMutablePointer(bitPattern: 1)!, dst_size: 0, src_ptr: UnsafePointer(bitPattern: 1)!, src_size: 0, state: nil)
    private let capacity: Int, writeFunc: (Data?) throws -> Void
    private var over = false

    public init(_ operation: FilterOperation, using algorithm: Algorithm, bufferCapacity: Int = 65536, writingTo writeFunc: @escaping (Data?) throws -> Void) throws {
        capacity = bufferCapacity; self.writeFunc = writeFunc
        guard compression_stream_init(&stream, operation == .compress ? COMPRESSION_STREAM_ENCODE : COMPRESSION_STREAM_DECODE, algorithm.rawValue) == COMPRESSION_STATUS_OK else { throw FilterError.invalidState }
    }
    deinit { compression_stream_destroy(&stream) }

    public func write<D: DataProtocol>(_ data: D?) throws {
        guard let data, !data.isEmpty else { try finalize(); return }
        guard !over else { throw FilterError.invalidState }
        try pass([UInt8](data), last: false)
    }
    public func finalize() throws {
        guard !over else { return }
        try pass([], last: true)
        over = true
        try writeFunc(nil)
    }
    private func pass(_ bytes: [UInt8], last: Bool) throws {
        let out = UnsafeMutablePointer<UInt8>.allocate(capacity: capacity); defer { out.deallocate() }
        try (bytes.isEmpty ? [0] : bytes).withUnsafeBufferPointer { given in
            stream.src_ptr = given.baseAddress!; stream.src_size = bytes.count
            while true {
                stream.dst_ptr = out; stream.dst_size = capacity
                let status = compression_stream_process(&stream, last ? 1 : 0)
                guard status != COMPRESSION_STATUS_ERROR else { throw FilterError.invalidData }
                if stream.dst_size < capacity { try writeFunc(Data(bytes: out, count: capacity - stream.dst_size)) }
                if status == COMPRESSION_STATUS_END || stream.dst_size > 0 { return }
            }
        }
    }
}

public final class InputFilter<D: DataProtocol> {
    private var filter: OutputFilter!, ready = Data(), done = false
    private let read: (Int) throws -> D?, capacity: Int

    public init(_ operation: FilterOperation, using algorithm: Algorithm, bufferCapacity: Int = 65536, readingFrom readFunc: @escaping (Int) throws -> D?) throws {
        read = readFunc; capacity = bufferCapacity
        filter = try OutputFilter(operation, using: algorithm, bufferCapacity: bufferCapacity) { [unowned self] in if let data = $0 { ready.append(data) } }
    }
    public func readData(ofLength count: Int) throws -> Data? {
        while ready.count < count, !done {
            if let data = try read(capacity), !data.isEmpty { try filter.write(data) } else { try filter.finalize(); done = true }
        }
        guard !ready.isEmpty else { return nil }
        let out = ready.prefix(count)
        ready = Data(ready.dropFirst(count))
        return Data(out)
    }
}
