// The log read back (`import OSLog`): the store of the process holds no entry, as what an app logs goes to
// standard error and is kept nowhere. An archive's cannot be read.
import Foundation

open class OSLogEntry: NSObject {
    public enum StoreCategory: Int, Sendable { case undefined = 0, metadata, shortTerm, longTermAuto, longTerm1, longTerm3, longTerm7, longTerm14, longTerm30 }
    public let composedMessage: String, date: Date
    open var storeCategory: StoreCategory { .undefined }
    init(composedMessage: String, date: Date) { self.composedMessage = composedMessage; self.date = date }
}

public protocol OSLogEntryFromProcess { var activityIdentifier: UInt64 { get }; var process: String { get }; var processIdentifier: Int32 { get }; var sender: String { get }; var threadIdentifier: UInt64 { get } }
public protocol OSLogEntryWithPayload { var category: String { get }; var formatString: String { get }; var subsystem: String { get } }

open class OSLogEntryLog: OSLogEntry, OSLogEntryFromProcess, OSLogEntryWithPayload {
    public enum Level: Int, Sendable { case undefined = 0, debug, info, notice, error, fault }
    public let level: Level, category: String, subsystem: String, formatString: String
    public var activityIdentifier: UInt64 { 0 }
    public var threadIdentifier: UInt64 { 0 }
    public var process: String { ProcessInfo.processInfo.processName }
    public var sender: String { process }
    public var processIdentifier: Int32 { ProcessInfo.processInfo.processIdentifier }
    init(level: Level, category: String, subsystem: String, message: String, date: Date) {
        self.level = level; self.category = category; self.subsystem = subsystem; formatString = message
        super.init(composedMessage: message, date: date)
    }
}

open class OSLogPosition: NSObject {}

open class OSLogEnumerator: NSObject {
    public struct Options: OptionSet, Sendable {
        public let rawValue: UInt
        public init(rawValue: UInt) { self.rawValue = rawValue }
        public static let reverse = Options(rawValue: 1)
    }
}

open class OSLogStore: NSObject {
    public enum Scope: Int, Sendable { case currentProcessIdentifier = 1 }
    public init(scope: Scope) throws {}
    public init(url: URL) throws { throw NSError(domain: NSCocoaErrorDomain, code: CocoaError.Code.fileReadNoSuchFile.rawValue, userInfo: [NSURLErrorKey: url]) }
    open func position(date: Date) -> OSLogPosition { OSLogPosition() }
    open func position(timeIntervalSinceEnd seconds: TimeInterval) -> OSLogPosition { OSLogPosition() }
    open func position(timeIntervalSinceLatestBoot seconds: TimeInterval) -> OSLogPosition { OSLogPosition() }
    public func getEntries(with options: OSLogEnumerator.Options = [], at position: OSLogPosition? = nil, matching predicate: NSPredicate? = nil) throws -> AnySequence<OSLogEntry> { AnySequence([]) }
}
