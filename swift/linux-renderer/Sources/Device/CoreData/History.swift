import Foundation

// A store's persistent history: what other processes (a widget, iCloud) wrote. None does here: the store is in
// this process's memory, and its history is empty.

open class NSPersistentHistoryToken: NSObject, NSCopying, NSSecureCoding {
    public static var supportsSecureCoding: Bool { true }
    public override init() {}
    public required init?(coder: NSCoder) {}
    open func encode(with coder: NSCoder) {}
    open func copy(with zone: NSZone? = nil) -> Any { self }
}
public enum NSPersistentHistoryChangeType: Int, Sendable { case insert = 0, update, delete }
public enum NSPersistentHistoryResultType: Int, Sendable { case statusOnly = 0, objectIDs, count, transactionsOnly, changesOnly, transactionsAndChanges }
open class NSPersistentHistoryChange: NSObject {
    public let changeID: Int64, changedObjectID: NSManagedObjectID, changeType: NSPersistentHistoryChangeType
    open var tombstone: [AnyHashable: Any]? { nil }
    init(changeID: Int64, changedObjectID: NSManagedObjectID, changeType: NSPersistentHistoryChangeType) { self.changeID = changeID; self.changedObjectID = changedObjectID; self.changeType = changeType }
}
open class NSPersistentHistoryTransaction: NSObject {
    public let timestamp = Date(), transactionNumber: Int64 = 0, token = NSPersistentHistoryToken()
    open var changes: [NSPersistentHistoryChange]? { nil }
    open var storeID: String { "" }
    open var bundleID: String { Bundle.main.bundleIdentifier ?? "" }
    open var processID: String { ProcessInfo.processInfo.processName }
    open var contextName: String? { nil }
    open var author: String? { nil }
    open func objectIDNotification() -> Notification { Notification(name: .NSManagedObjectContextDidSave) }
}
open class NSPersistentHistoryChangeRequest: NSPersistentStoreRequest {
    open var resultType: NSPersistentHistoryResultType = .transactionsAndChanges
    public private(set) var token: NSPersistentHistoryToken?
    open var fetchRequest: NSFetchRequest<NSFetchRequestResult>?
    open class func fetchHistory(after token: NSPersistentHistoryToken?) -> Self { made(token) }
    open class func fetchHistory(after date: Date) -> Self { made(nil) }
    open class func fetchHistory(after transaction: NSPersistentHistoryTransaction?) -> Self { made(transaction?.token) }
    open class func deleteHistory(before token: NSPersistentHistoryToken?) -> Self { deleting(token) }
    open class func deleteHistory(before date: Date) -> Self { deleting(nil) }
    public required override init() {}
    private class func made(_ token: NSPersistentHistoryToken?) -> Self { let r = Self(); r.token = token; return r }
    private class func deleting(_ token: NSPersistentHistoryToken?) -> Self { let r = made(token); r.resultType = .statusOnly; return r }
}
open class NSPersistentHistoryResult: NSPersistentStoreResult {
    public let resultType: NSPersistentHistoryResultType
    /// No transaction, whatever is asked.
    open var result: Any? {
        switch resultType {
        case .statusOnly: true
        case .count: 0
        case .objectIDs: [NSManagedObjectID]()
        case .changesOnly: [NSPersistentHistoryChange]()
        case .transactionsOnly, .transactionsAndChanges: [NSPersistentHistoryTransaction]()
        }
    }
    init(resultType: NSPersistentHistoryResultType) { self.resultType = resultType }
}
