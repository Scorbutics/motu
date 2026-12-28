#if os(WASI)
import Foundation
import MotuProtocol

// The module's C ABI, what the page's app worker calls (packages/ios-wasm/page/app-worker.js). A request
// goes in as UTF-8 the page writes into memory it took with `motu_alloc`; the answers (a JSON array) come
// out in one buffer, the frame that follows one in another.

private final class OutBuffer {
    var pointer = UnsafeMutableRawPointer.allocate(byteCount: 1 << 16, alignment: 8)
    var capacity = 1 << 16
    var length: Int32 = 0

    func write(_ bytes: [UInt8]) {
        if bytes.count > capacity {
            pointer.deallocate()
            capacity = max(bytes.count, capacity * 2)
            pointer = UnsafeMutableRawPointer.allocate(byteCount: capacity, alignment: 8)
        }
        bytes.withUnsafeBytes { if let base = $0.baseAddress { pointer.copyMemory(from: base, byteCount: bytes.count) } }
        length = Int32(bytes.count)
    }
}

nonisolated(unsafe) private let answers = OutBuffer()
nonisolated(unsafe) private let frames = OutBuffer()

@_expose(wasm, "motu_alloc")
@_cdecl("motu_alloc")
public func motuAlloc(_ size: Int32) -> UnsafeMutableRawPointer {
    UnsafeMutableRawPointer.allocate(byteCount: Int(max(size, 1)), alignment: 8)
}

@_expose(wasm, "motu_free")
@_cdecl("motu_free")
public func motuFree(_ pointer: UnsafeMutableRawPointer?) { pointer?.deallocate() }

@_expose(wasm, "motu_out_ptr")
@_cdecl("motu_out_ptr")
public func motuOutPointer() -> UnsafeMutableRawPointer { answers.pointer }

@_expose(wasm, "motu_frame_ptr")
@_cdecl("motu_frame_ptr")
public func motuFramePointer() -> UnsafeMutableRawPointer { frames.pointer }

@_expose(wasm, "motu_frame_len")
@_cdecl("motu_frame_len")
public func motuFrameLength() -> Int32 { frames.length }

/// One NRP request; its answers' length in the out buffer.
@_expose(wasm, "motu_request")
@_cdecl("motu_request")
public func motuRequest(_ pointer: UnsafeRawPointer?, _ length: Int32) -> Int32 {
    let text = pointer.map { String(decoding: UnsafeRawBufferPointer(start: $0, count: Int(length)), as: UTF8.self) } ?? ""
    let replies = BrowserLagoon.shared?.request(text) ?? [Nrp.error(seq: 0, code: 2, message: "motu_start was not called")]
    if replies.contains(where: { $0["frame"] as? String == "follows" }) { frames.write(BrowserLagoon.shared?.frame ?? []) }
    answers.write([UInt8](("[" + replies.map(FlatJSON.text).joined(separator: ",") + "]").utf8))
    return answers.length
}
#endif
