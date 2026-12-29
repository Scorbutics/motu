// The stores a coordinator says it has. There is one store, in memory (CoreData.swift): an added one is the same
// one under another name and address, and no file is read: a file's metadata cannot be.
import AppleAdditions
import Foundation

public let NSReadOnlyPersistentStoreOption = "NSReadOnlyPersistentStoreOption"
public let NSSQLitePragmasOption = "NSSQLitePragmasOption"
public let NSSQLiteAnalyzeOption = "NSSQLiteAnalyzeOption"
public let NSSQLiteManualVacuumOption = "NSSQLiteManualVacuumOption"
public let NSPersistentStoreFileProtectionKey = "NSPersistentStoreFileProtectionKey"
public let NSStoreTypeKey = "NSStoreType", NSStoreUUIDKey = "NSStoreUUID", NSStoreModelVersionHashesKey = "NSStoreModelVersionHashes", NSStoreModelVersionIdentifiersKey = "NSStoreModelVersionIdentifiers"
public let NSSQLiteErrorDomain = "NSSQLiteErrorDomain"

open class NSPersistentStore: NSObject {
    public struct StoreType: Hashable, Sendable {
        public let rawValue: String
        public init(rawValue: String) { self.rawValue = rawValue }
        public static let sqlite = StoreType(rawValue: NSSQLiteStoreType), binary = StoreType(rawValue: NSBinaryStoreType), inMemory = StoreType(rawValue: NSInMemoryStoreType)
    }
    public let type: String, configurationName: String
    public var url: URL?, identifier: String! = UUID().uuidString, isReadOnly = false
    public let options: [AnyHashable: Any]?
    public weak var persistentStoreCoordinator: NSPersistentStoreCoordinator?
    public var metadata: [String: Any]! { [NSStoreTypeKey: type, NSStoreUUIDKey: identifier!] }
    init(type: String, configuration: String?, url: URL?, options: [AnyHashable: Any]?, in coordinator: NSPersistentStoreCoordinator) {
        self.type = type; configurationName = configuration ?? "PF_DEFAULT_CONFIGURATION_NAME"; self.url = url; self.options = options
        persistentStoreCoordinator = coordinator
        isReadOnly = (options?[NSReadOnlyPersistentStoreOption] as? NSNumber)?.boolValue ?? false
    }
}

extension NSPersistentStoreCoordinator {
    @discardableResult public func addPersistentStore(ofType storeType: String, configurationName configuration: String?, at storeURL: URL?, options: [AnyHashable: Any]? = nil) throws -> NSPersistentStore {
        let store = NSPersistentStore(type: storeType, configuration: configuration, url: storeURL, options: options, in: self)
        persistentStores.append(store)
        return store
    }
    @discardableResult public func addPersistentStore(type: NSPersistentStore.StoreType, configuration: String? = nil, at storeURL: URL, options: [AnyHashable: Any]? = nil) throws -> NSPersistentStore {
        try addPersistentStore(ofType: type.rawValue, configurationName: configuration, at: storeURL, options: options)
    }
    public func remove(_ store: NSPersistentStore) throws { persistentStores.removeAll { $0 === store } }
    public func persistentStore(for url: URL) -> NSPersistentStore? { persistentStores.first { $0.url == url } }
    public func url(for store: NSPersistentStore) -> URL { store.url ?? URL(fileURLWithPath: "/dev/null") }
    public func destroyPersistentStore(at url: URL, ofType storeType: String, options: [AnyHashable: Any]? = nil) throws {}
    /// No file is read or written: there is nothing at the source.
    public func replacePersistentStore(at destinationURL: URL, destinationOptions: [AnyHashable: Any]? = nil, withPersistentStoreFrom sourceURL: URL, sourceOptions: [AnyHashable: Any]? = nil, ofType storeType: String) throws {
        throw NSError(domain: NSCocoaErrorDomain, code: CocoaError.Code.fileReadNoSuchFile.rawValue, userInfo: [NSURLErrorKey: sourceURL])
    }
    public class func metadataForPersistentStore(ofType storeType: String, at url: URL, options: [AnyHashable: Any]? = nil) throws -> [String: Any] {
        throw NSError(domain: NSCocoaErrorDomain, code: CocoaError.Code.fileReadNoSuchFile.rawValue, userInfo: [NSURLErrorKey: url])
    }
    /// There is one store, in memory: moved, it is the same one at another address.
    @discardableResult public func migratePersistentStore(_ store: NSPersistentStore, to storeURL: URL, options: [AnyHashable: Any]? = nil, withType storeType: String) throws -> NSPersistentStore {
        try remove(store); return try addPersistentStore(ofType: storeType, configurationName: store.configurationName, at: storeURL, options: options)
    }
    @discardableResult public func migratePersistentStore(_ store: NSPersistentStore, to storeURL: URL, options: [AnyHashable: Any]? = nil, type: NSPersistentStore.StoreType) throws -> NSPersistentStore {
        try migratePersistentStore(store, to: storeURL, options: options, withType: type.rawValue)
    }
    public func destroyPersistentStore(at url: URL, type: NSPersistentStore.StoreType, options: [AnyHashable: Any]? = nil) throws {}
    public func replacePersistentStore(at destinationURL: URL, destinationOptions: [AnyHashable: Any]? = nil, withPersistentStoreFrom sourceURL: URL, sourceOptions: [AnyHashable: Any]? = nil, type: NSPersistentStore.StoreType) throws {
        try replacePersistentStore(at: destinationURL, destinationOptions: destinationOptions, withPersistentStoreFrom: sourceURL, sourceOptions: sourceOptions, ofType: type.rawValue)
    }
    public class func metadataForPersistentStore(type: NSPersistentStore.StoreType, at url: URL, options: [AnyHashable: Any]? = nil) throws -> [String: Any] {
        try metadataForPersistentStore(ofType: type.rawValue, at: url, options: options)
    }
    public func currentPersistentHistoryToken(fromStores stores: [Any]?) -> NSPersistentHistoryToken? { nil }
    public func perform(_ block: @escaping () -> Void) { DispatchQueue.main.async(execute: DispatchWorkItem(block: block)) }
    public func performAndWait(_ block: () -> Void) { block() }
}

extension NSManagedObjectModel {
    /// A store's metadata is never read here, so nothing contradicts it.
    public func isConfiguration(withName configuration: String?, compatibleWithStoreMetadata metadata: [String: Any]) -> Bool { true }
}

extension NSManagedObjectContext {
    /// To the one store there is.
    public func assign(_ object: Any, to store: NSPersistentStore) {}
    /// Every identifier is permanent here from the start.
    public func obtainPermanentIDs(for objects: [NSManagedObject]) throws {}
}

extension NSPersistentHistoryTransaction {
    /// No history is kept.
    public class var fetchRequest: NSFetchRequest<NSFetchRequestResult>? { nil }
    public class var entityDescription: NSEntityDescription? { nil }
}
