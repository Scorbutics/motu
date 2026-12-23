#if os(WASI)
import Foundation

// What Foundation has on Linux and not on WebAssembly, as far as Apple's interfaces here name it.

/// How far a task is. Told, not observed: WASI has no KVO, and nothing here takes long.
open class Progress: NSObject, @unchecked Sendable {
    open var totalUnitCount: Int64
    open var completedUnitCount: Int64 = 0
    open var fractionCompleted: Double { totalUnitCount > 0 ? Double(completedUnitCount) / Double(totalUnitCount) : 0 }
    open var isFinished: Bool { totalUnitCount > 0 && completedUnitCount >= totalUnitCount }
    open private(set) var isCancelled = false
    open var cancellationHandler: (() -> Void)?

    public init(totalUnitCount: Int64) { self.totalUnitCount = totalUnitCount }
    open func cancel() { isCancelled = true; cancellationHandler?() }
}

extension Data.WritingOptions {
    /// A plain write: WASI has no temporary file to be atomic with, and a page's files no other reader.
    /// (Foundation's own is marked unavailable there.)
    public static var atomic: Data.WritingOptions { [] }
}
#endif
