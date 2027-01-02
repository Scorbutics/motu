#if os(WASI)
import CMotuPage
import Foundation

/// A model staged with the lagoon (packages/ios-wasm/stage.mjs --model), which the page runs beside the app: what an app's
/// lagoon puts in the place of Core ML, which only runs on Apple's systems. The app's screen goes on while it works.
public struct PageModel: Sendable {
    public struct Failure: Error, CustomStringConvertible { public let description: String }

    private let name: String

    /// Nil when the lagoon was staged without this model.
    public init?(_ name: String) {
        guard Array(name.utf8).withUnsafeBytes({ motu_page_has($0.baseAddress, Int32($0.count)) }) == 1 else { return nil }
        self.name = name
    }

    /// The model's answer: as many numbers as its one input takes, in its order. The first time, the page downloads the model.
    public func callAsFunction(_ numbers: [Float]) async throws -> [Float] {
        let answer = try await Answers.ask { id in
            Array(name.utf8).withUnsafeBytes { name in
                numbers.withUnsafeBufferPointer { motu_page_run(id, name.baseAddress, Int32(name.count), $0.baseAddress, Int32($0.count)) }
            }
        }
        return answer.bytes.withUnsafeBytes { Array($0.bindMemory(to: Float.self)) }
    }

    /// An image file's pixels, 0xAARRGGBB, row by row, the right way up, as the browser decodes it.
    public static func pixels(of file: Data) async throws -> (pixels: [Int32], width: Int, height: Int) {
        let answer = try await Answers.ask { id in file.withUnsafeBytes { motu_page_picture(id, $0.baseAddress, Int32($0.count)) } }
        return (answer.bytes.withUnsafeBytes { Array($0.bindMemory(to: Int32.self)) }, answer.width, answer.height)
    }
}

/// What was asked of the page and not answered yet. One thread: nothing here runs at the same time.
private enum Answers {
    struct Answer: Sendable { let bytes: [UInt8]; let width: Int, height: Int }
    nonisolated(unsafe) static var waiting: [Int32: CheckedContinuation<Answer, any Error>] = [:]
    nonisolated(unsafe) static var last: Int32 = 0

    static func ask(_ post: (Int32) -> Void) async throws -> Answer {
        // Nobody asks the module for a frame while nothing is due, and its tasks only go on between two requests: a sleep
        // is due. Under a tenth of a second the page takes the app for animated, and asks at each of the screen's frames.
        let awake = Task { while !Task.isCancelled { try? await Task.sleep(for: .milliseconds(90)) } }
        defer { awake.cancel() }
        return try await withCheckedThrowingContinuation { continuation in
            last += 1
            waiting[last] = continuation
            post(last)
        }
    }
}

@_expose(wasm, "motu_page_answer")
@_cdecl("motu_page_answer")
public func motuPageAnswer(_ id: Int32, _ good: Int32, _ pointer: UnsafeRawPointer?, _ size: Int32, _ width: Int32, _ height: Int32) {
    guard let continuation = Answers.waiting.removeValue(forKey: id) else { return }
    let bytes = [UInt8](UnsafeRawBufferPointer(start: pointer, count: Int(size)))
    if good == 1 { continuation.resume(returning: .init(bytes: bytes, width: Int(width), height: Int(height))) }
    else { continuation.resume(throwing: PageModel.Failure(description: String(decoding: bytes, as: UTF8.self))) }
}
#endif
