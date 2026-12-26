// The search of the person's iCloud files, on a device signed in to no account: it gathers nothing, and says so. A
// file here is never iCloud's.
public import Foundation

open class NSMetadataItem: NSObject, @unchecked Sendable {
    public init?(url: URL) { return nil }
    open func value(forAttribute key: String) -> Any? { nil }
    open func values(forAttributes keys: [String]) -> [String: Any]? { nil }
    open var attributes: [String] { [] }
}

public protocol NSMetadataQueryDelegate: AnyObject {}

open class NSMetadataQuery: NSObject, @unchecked Sendable {
    public weak var delegate: (any NSMetadataQueryDelegate)?
    open var predicate: NSPredicate?
    open var sortDescriptors: [NSSortDescriptor] = []
    open var valueListAttributes: [String] = []
    open var groupingAttributes: [String]?
    open var notificationBatchingInterval: TimeInterval = 1
    open var searchScopes: [Any] = []
    open var searchItems: [Any]?
    open var operationQueue: OperationQueue?
    open private(set) var isStarted = false, isStopped = true
    open var isGathering: Bool { false }
    open var results: [Any] { [] }
    open var resultCount: Int { 0 }
    open func result(at idx: Int) -> Any { preconditionFailure("NSMetadataQuery: no result at \(idx)") }
    open func index(ofResult result: Any) -> Int { NSNotFound }
    open func enumerateResults(_ block: (Any, Int, UnsafeMutablePointer<ObjCBool>) -> Void) {}
    open func disableUpdates() {}
    open func enableUpdates() {}

    @discardableResult open func start() -> Bool {
        guard !isStarted else { return false }
        (isStarted, isStopped) = (true, false)
        (operationQueue ?? .main).addOperation { [weak self] in
            guard let self, self.isStarted else { return }
            for name in [Notification.Name.NSMetadataQueryDidStartGathering, .NSMetadataQueryDidFinishGathering] { NotificationCenter.default.post(name: name, object: self) }
        }
        return true
    }
    open func stop() { (isStarted, isStopped) = (false, true) }
}
extension Notification.Name {
    public static let NSMetadataQueryDidStartGathering = Notification.Name("NSMetadataQueryDidStartGatheringNotification")
    public static let NSMetadataQueryGatheringProgress = Notification.Name("NSMetadataQueryGatheringProgressNotification")
    public static let NSMetadataQueryDidFinishGathering = Notification.Name("NSMetadataQueryDidFinishGatheringNotification")
    public static let NSMetadataQueryDidUpdate = Notification.Name("NSMetadataQueryDidUpdateNotification")
}
public let NSMetadataQueryUpdateAddedItemsKey = "kMDQueryUpdateAddedItems", NSMetadataQueryUpdateChangedItemsKey = "kMDQueryUpdateChangedItems", NSMetadataQueryUpdateRemovedItemsKey = "kMDQueryUpdateRemovedItems"
public let NSMetadataQueryUbiquitousDocumentsScope = "NSMetadataQueryUbiquitousDocumentsScope", NSMetadataQueryUbiquitousDataScope = "NSMetadataQueryUbiquitousDataScope"
public let NSMetadataQueryAccessibleUbiquitousExternalDocumentsScope = "NSMetadataQueryAccessibleUbiquitousExternalDocumentsScope"
public let NSMetadataItemFSNameKey = "kMDItemFSName", NSMetadataItemDisplayNameKey = "kMDItemDisplayName", NSMetadataItemURLKey = "kMDItemURL", NSMetadataItemPathKey = "kMDItemPath", NSMetadataItemFSSizeKey = "kMDItemFSSize"
public let NSMetadataItemFSCreationDateKey = "kMDItemFSCreationDate", NSMetadataItemFSContentChangeDateKey = "kMDItemFSContentChangeDate", NSMetadataItemContentTypeKey = "kMDItemContentType", NSMetadataItemIsUbiquitousKey = "NSMetadataItemIsUbiquitousKey"
public let NSMetadataUbiquitousItemDownloadingStatusKey = "NSMetadataUbiquitousItemDownloadingStatusKey", NSMetadataUbiquitousItemDownloadingStatusNotDownloaded = "NSMetadataUbiquitousItemDownloadingStatusNotDownloaded"
public let NSMetadataUbiquitousItemDownloadingStatusDownloaded = "NSMetadataUbiquitousItemDownloadingStatusDownloaded", NSMetadataUbiquitousItemDownloadingStatusCurrent = "NSMetadataUbiquitousItemDownloadingStatusCurrent"
public let NSMetadataUbiquitousItemPercentDownloadedKey = "NSMetadataUbiquitousItemPercentDownloadedKey", NSMetadataUbiquitousItemIsDownloadingKey = "NSMetadataUbiquitousItemIsDownloadingKey", NSMetadataUbiquitousItemIsUploadingKey = "NSMetadataUbiquitousItemIsUploadingKey", NSMetadataUbiquitousItemHasUnresolvedConflictsKey = "NSMetadataUbiquitousItemHasUnresolvedConflictsKey"

public struct URLUbiquitousItemDownloadingStatus: RawRepresentable, Hashable, Sendable {
    public let rawValue: String
    public init(rawValue: String) { self.rawValue = rawValue }
    public static let notDownloaded = Self(rawValue: "NSURLUbiquitousItemDownloadingStatusNotDownloaded"), downloaded = Self(rawValue: "NSURLUbiquitousItemDownloadingStatusDownloaded"), current = Self(rawValue: "NSURLUbiquitousItemDownloadingStatusCurrent")
}

extension URLResourceValues {
    public var isUbiquitousItem: Bool? { nil }
    public var ubiquitousItemDownloadingStatus: URLUbiquitousItemDownloadingStatus? { nil }
    public var ubiquitousItemIsDownloading: Bool? { nil }
    public var ubiquitousItemIsUploading: Bool? { nil }
    public var ubiquitousItemIsUploaded: Bool? { nil }
    public var ubiquitousItemHasUnresolvedConflicts: Bool? { nil }
}
