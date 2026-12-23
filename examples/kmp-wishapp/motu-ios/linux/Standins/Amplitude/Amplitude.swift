// The calls WishApp makes, and nothing sent (../README.md).
public final class Amplitude {
    public final class DefaultTracking { public var sessions = false }
    private nonisolated(unsafe) static let one = Amplitude()
    public static func instance() -> Amplitude { one }
    public let defaultTracking = DefaultTracking()
    public func initializeApiKey(_ key: String) {}
    public func logEvent(_ name: String, withEventProperties properties: [String: Any]?) {}
}
