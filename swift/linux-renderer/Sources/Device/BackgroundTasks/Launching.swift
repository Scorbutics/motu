#if !os(WASI)
import AppleAdditions
import Dispatch
#endif

extension BGTaskScheduler {
    /// Taken, and never called: nothing launches the app in the background here.
    @discardableResult
    public func register(forTaskWithIdentifier identifier: String, using queue: DispatchQueue?, launchHandler: @escaping (BGTask) -> Void) -> Bool { true }
}
