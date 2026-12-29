// Core Data on Linux (docs/proposals/ios-coredata-swiftdata.md, kind C): a real store, in memory, behind
// the public API an app uses. Written from Apple's documentation and the pinned SDK's declarations; the
// behaviour is this module's own.
//
//   NSManagedObjectModel   the app's own .xcdatamodeld (Model.swift), found where the app's resources are
//   NSManagedObject        its values by key; relationships keep their inverse, as Core Data does;
//                          observable (ObservableObject, and its context redraws a fetch that read it)
//   NSManagedObjectContext insert, delete, fetch and count through an NSFetchRequest (Predicates.swift:
//                          NSPredicate(format:), NSSortDescriptor(key:) and key paths), save, rollback
//   NSPersistentContainer  the model, one coordinator holding the objects, a view context
//
// The store is in memory whatever the description says (a renderer's mount is a fresh device). An
// entity Xcode would generate a class for (codegen "class") gets one from the CoreDataModels build
// plugin; a class an app writes with @NSManaged needs its accessors supplied at link time (the proposal's
// spike), and one marked @objc(Name) does not compile on Linux.
@_exported import Foundation
@_exported import AppleAdditions
import MotuCombine
import Observation

// MARK: - Objects

public protocol NSFetchRequestResult: AnyObject {}

open class NSManagedObject: NSObject, NSFetchRequestResult, ObservableObject {
    public let entity: NSEntityDescription
    public private(set) weak var managedObjectContext: NSManagedObjectContext?
    public private(set) lazy var objectID = NSManagedObjectID(entity: entity)
    var values: [String: Any] = [:]
    var committed: [String: Any] = [:]
    public internal(set) var isInserted = false
    public internal(set) var isUpdated = false
    public internal(set) var isDeleted = false
    public var isFault: Bool { false }
    private lazy var willChange = ObservableObjectPublisher()
    public var objectWillChange: ObservableObjectPublisher { willChange }

    public required init(entity: NSEntityDescription, insertInto context: NSManagedObjectContext?) {
        self.entity = entity
        super.init()
        for attribute in entity.attributesByName.values { if let value = attribute.defaultValue { values[attribute.name] = value } }
        Classes.register(type(of: self), for: entity)
        if let context { context.insert(self) }
    }

    /// NSObject's, which every class of Objective-C has: an object of no context. A class of no loaded model stops the
    /// app, as it does on iOS once the object is used.
    public required convenience override init() { self.init(entity: Self.entity(), insertInto: nil) }

    /// An object of this class's entity in the context's model, inserted into the context.
    public required convenience init(context: NSManagedObjectContext) {
        guard let entity = context.model?.entity(for: Self.self) else {
            fatalError("No NSEntityDescription in the context's model for class \(Self.self)")
        }
        self.init(entity: entity, insertInto: context)
    }

    /// The entity of this class in the model loaded last (Core Data: in the model the class belongs to).
    open class func entity() -> NSEntityDescription {
        guard let entity = NSManagedObjectModel.loaded.lazy.compactMap({ $0.entity(for: self) }).first else {
            fatalError("No NSEntityDescription for class \(self) in a loaded model")
        }
        return entity
    }

    /// An entity's own `fetchRequest()`, which returns its type, is preferred, as it is over Objective-C's.
    @_disfavoredOverload open class func fetchRequest() -> NSFetchRequest<NSFetchRequestResult> {
        NSFetchRequest(entityName: entity().name ?? String(describing: self))
    }

    open func awakeFromInsert() {}
    open func awakeFromFetch() {}
    open func willSave() {}
    open func didSave() {}
    open func prepareForDeletion() {}
    /// Asked before a save; the model's own rules are not looked at here.
    open func validateForInsert() throws {}
    open func validateForUpdate() throws {}
    open func validateForDelete() throws {}
    open func awake(fromSnapshotEvents flags: NSSnapshotEventType) {}
    open func willTurnIntoFault() {}
    open func didTurnIntoFault() {}
    open func willAccessValue(forKey key: String?) {}
    open func didAccessValue(forKey key: String?) {}
    open func willChangeValue(forKey key: String) {}
    open func didChangeValue(forKey key: String) {}

    open func value(forKey key: String) -> Any? {
        managedObjectContext?.read()
        return values[key]
    }

    open func setValue(_ value: Any?, forKey key: String) {
        let old = values[key]
        if let relationship = entity.relationshipsByName[key] {
            relate(key, relationship, old: old, new: value)
        }
        change { values[key] = value }
    }

    open func primitiveValue(forKey key: String) -> Any? { values[key] }
    open func setPrimitiveValue(_ value: Any?, forKey key: String) { values[key] = value }

    /// A dotted key path, through to-one relationships.
    open func value(forKeyPath keyPath: String) -> Any? {
        var current: Any? = self
        for key in keyPath.split(separator: ".") { current = (current as? NSManagedObject)?.value(forKey: String(key)) }
        return current
    }

    /// The objects of a to-many relationship, which changing changes the relationship.
    open func mutableSetValue(forKey key: String) -> ManagedSet { ManagedSet(owner: self, key: key) }

    public func changedValues() -> [String: Any] {
        values.filter { key, value in !Self.same(committed[key], value) }
    }
    public var hasChanges: Bool { isInserted || isDeleted || isUpdated }

    /// Counts this object's changes: a fetched results controller reports an update when it moved.
    var changeCount = 0

    func change(_ body: () -> Void) {
        willChange.send()
        changeCount += 1
        if let context = managedObjectContext {
            context.changing { body(); if !isInserted { isUpdated = true; context.updated.insert(self) } }
        } else {
            body()
        }
    }

    /// The other side of a relationship follows this side, as Core Data keeps it.
    private func relate(_ key: String, _ relationship: NSRelationshipDescription, old: Any?, new: Any?) {
        guard let inverse = relationship.inverseRelationship?.name else { return }
        let before = Self.objects(old), after = Self.objects(new)
        for gone in before where !after.contains(where: { $0 === gone }) { gone.unrelate(inverse, from: self) }
        for added in after where !before.contains(where: { $0 === added }) { added.relate(inverse, to: self) }
    }

    private func unrelate(_ key: String, from object: NSManagedObject) {
        guard let relationship = entity.relationshipsByName[key] else { return }
        if relationship.isToMany {
            change { values[key] = NSSet(array: Self.objects(values[key]).filter { $0 !== object }) }
        } else if (values[key] as? NSManagedObject) === object {
            change { values[key] = nil }
        }
    }

    private func relate(_ key: String, to object: NSManagedObject) {
        guard let relationship = entity.relationshipsByName[key] else { return }
        if relationship.isToMany {
            let current = Self.objects(values[key])
            if !current.contains(where: { $0 === object }) { change { values[key] = NSSet(array: current + [object]) } }
        } else {
            let previous = values[key] as? NSManagedObject
            if previous !== object {
                if let previous, let inverse = relationship.inverseRelationship?.name { previous.unrelate(inverse, from: self) }
                change { values[key] = object }
            }
        }
    }

    static func objects(_ value: Any?) -> [NSManagedObject] {
        switch value {
        case let object as NSManagedObject: return [object]
        case let set as NSSet: return set.allObjects.compactMap { $0 as? NSManagedObject }
        case let set as NSOrderedSet: return set.array.compactMap { $0 as? NSManagedObject }
        case let array as [Any]: return array.compactMap { $0 as? NSManagedObject }
        case nil: return []
        default:
            // A Swift Set or Array of the app's classes (an @NSManaged `Set<Tag>`).
            let mirror = Mirror(reflecting: value!)
            guard mirror.displayStyle == .set || mirror.displayStyle == .collection else { return [] }
            return mirror.children.compactMap { $0.value as? NSManagedObject }
        }
    }

    static func same(_ a: Any?, _ b: Any?) -> Bool {
        switch (a, b) {
        case (nil, nil): return true
        case let (a as AnyHashable, b as AnyHashable): return a == b
        case let (a as AnyObject, b as AnyObject): return a === b
        default: return false
        }
    }

    // Typed values, as the classes the CoreDataModels plugin generates read them.
    public func _value<T>(_ key: String) -> T? { value(forKey: key) as? T }
    public func _scalar<T: Numeric>(_ key: String) -> T {
        switch value(forKey: key) {
        case let value as T: return value
        case let value as Int: return T(exactly: value) ?? 0
        case let value as NSNumber: return T(exactly: value.int64Value) ?? 0
        default: return 0
        }
    }
    public func _bool(_ key: String) -> Bool {
        switch value(forKey: key) {
        case let value as Bool: return value
        case let value as NSNumber: return value.boolValue
        default: return false
        }
    }
    public func _floating<T: BinaryFloatingPoint>(_ key: String) -> T {
        switch value(forKey: key) {
        case let value as T: return value
        case let value as Double: return T(value)
        case let value as Float: return T(value)
        case let value as NSNumber: return T(value.doubleValue)
        default: return 0
        }
    }
    public func _add(_ object: NSManagedObject, to key: String) { setValue(NSSet(array: Self.objects(values[key]) + [object]), forKey: key) }
    public func _remove(_ object: NSManagedObject, from key: String) { setValue(NSSet(array: Self.objects(values[key]).filter { $0 !== object }), forKey: key) }
    public func _add(_ objects: NSSet, to key: String) { setValue(NSSet(array: Self.objects(values[key]) + Self.objects(objects)), forKey: key) }
    public func _remove(_ objects: NSSet, from key: String) {
        let gone = Self.objects(objects)
        setValue(NSSet(array: Self.objects(values[key]).filter { o in !gone.contains { $0 === o } }), forKey: key)
    }
}

/// A to-many relationship's objects, changed in place.
public final class ManagedSet {
    let owner: NSManagedObject, key: String
    init(owner: NSManagedObject, key: String) { self.owner = owner; self.key = key }
    public func add(_ object: Any) { if let o = object as? NSManagedObject { owner._add(o, to: key) } }
    public func remove(_ object: Any) { if let o = object as? NSManagedObject { owner._remove(o, from: key) } }
    public var count: Int { NSManagedObject.objects(owner.value(forKey: key)).count }
    public var allObjects: [Any] { NSManagedObject.objects(owner.value(forKey: key)) }
}

public final class NSManagedObjectID: NSObject, NSFetchRequestResult {
    nonisolated(unsafe) private static var next = 1
    public let entity: NSEntityDescription
    let number: Int
    public var isTemporaryID: Bool { false }
    init(entity: NSEntityDescription) {
        self.entity = entity
        number = Self.next
        Self.next += 1
    }
    public func uriRepresentation() -> URL { URL(string: "x-coredata://motu/\(entity.name ?? "")/p\(number)")! }
    public override var description: String { "<x-coredata://motu/\(entity.name ?? "")/p\(number)>" }
}

/// The class each entity's objects are made of (Core Data: the entity's managedObjectClassName).
enum Classes {
    nonisolated(unsafe) static var byEntity: [String: NSManagedObject.Type] = [:]
    nonisolated(unsafe) static var modules: [String] = []
    static func register(_ type: NSManagedObject.Type, for entity: NSEntityDescription) {
        guard let name = entity.name, type != NSManagedObject.self else { return }
        byEntity[name] = type
        if let module = String(reflecting: type).split(separator: ".").first.map(String.init), !modules.contains(module) { modules.append(module) }
    }
    /// The class an entity names: one seen already, else its name in a module a managed class was seen in.
    static func type(for entity: NSEntityDescription) -> NSManagedObject.Type {
        if let name = entity.name, let type = byEntity[name] { return type }
        let className = entity.managedObjectClassName
        let candidates = className.contains(".") ? [className] : modules.map { "\($0).\(className)" }
        for candidate in candidates { if let type = _typeByName(candidate) as? NSManagedObject.Type { return type } }
        return NSManagedObject.self
    }
}

// MARK: - Context

open class NSManagedObjectContext: NSObject, Observable {
    public enum ConcurrencyType: Sendable { case confinementConcurrencyType, privateQueueConcurrencyType, mainQueueConcurrencyType }
    public enum ScheduledTaskType: Sendable { case immediate, enqueued }

    public let concurrencyType: ConcurrencyType
    public var persistentStoreCoordinator: NSPersistentStoreCoordinator?
    public var parent: NSManagedObjectContext? {
        didSet { if persistentStoreCoordinator == nil { persistentStoreCoordinator = parent?.persistentStoreCoordinator } }
    }
    public var name: String?
    public var transactionAuthor: String?
    public var automaticallyMergesChangesFromParent = false
    public var mergePolicy: Any = NSMergePolicy.error
    public var shouldDeleteInaccessibleFaults = true
    public var stalenessInterval: TimeInterval = -1
    public let userInfo = NSMutableDictionary()
    public var retainsRegisteredObjects = false
    /// Kept for the app; no change is recorded in it.
    public var undoManager: UndoManager?
    public func setQueryGenerationFrom(_ generation: NSQueryGenerationToken?) throws {}
    public internal(set) var insertedObjects: Set<NSManagedObject> = []
    public internal(set) var deletedObjects: Set<NSManagedObject> = []
    var updated: Set<NSManagedObject> = []
    public var updatedObjects: Set<NSManagedObject> { updated }
    public var registeredObjects: Set<NSManagedObject> { Set(store?.all ?? []) }
    private let registrar = ObservationRegistrar()
    private var generation = 0

    public init(concurrencyType: ConcurrencyType) {
        self.concurrencyType = concurrencyType
        super.init()
    }

    var store: Storage? { persistentStoreCoordinator?.storage }
    var model: NSManagedObjectModel? { persistentStoreCoordinator?.managedObjectModel }

    public var hasChanges: Bool {
        read()
        return !insertedObjects.isEmpty || !deletedObjects.isEmpty || !updated.isEmpty
    }

    /// Read by a fetch, a count or a value: a view that did is drawn again when the context changes.
    func read() { registrar.access(self, keyPath: \.generation) }

    func changing(_ body: () -> Void) {
        registrar.withMutation(of: self, keyPath: \.generation) {
            body()
            generation += 1
        }
        noticeChange()
    }

    /// The fetched results controllers that watch this context, told of its changes once per pass of the
    /// main queue, as iOS tells them when it processes pending changes at the end of the event.
    var watchers: [() -> AnyObject?] = []
    private var noticePending = false

    func watch(_ watcher: FetchedResultsCore) { watchers.append { [weak watcher] in watcher } }

    private func noticeChange() {
        guard !noticePending, !watchers.isEmpty else { return }
        noticePending = true
        DispatchQueue.main.async { [weak self] in self?.processPendingChanges() }
    }

    public func processPendingChanges() {
        noticePending = false
        watchers.removeAll { $0() == nil }
        for watcher in watchers { (watcher() as? FetchedResultsCore)?.contextChanged() }
    }

    public func insert(_ object: NSManagedObject) {
        guard object.managedObjectContext !== self else { return }
        changing {
            object.setContext(self)
            object.isInserted = true
            object.isDeleted = false
            insertedObjects.insert(object)
            store?.add(object)
        }
        object.awakeFromInsert()
    }

    public func delete(_ object: NSManagedObject) {
        object.prepareForDeletion()
        changing {
            // Relationships: nullified on the other side, cascaded where the model says so.
            for (key, relationship) in object.entity.relationshipsByName {
                let related = NSManagedObject.objects(object.values[key])
                if relationship.deleteRule == .cascadeDeleteRule {
                    for other in related where !other.isDeleted { delete(other) }
                } else if let inverse = relationship.inverseRelationship?.name {
                    for other in related { other._removeInverse(inverse, of: object) }
                }
            }
            object.isDeleted = true
            if insertedObjects.remove(object) == nil { deletedObjects.insert(object) }
            updated.remove(object)
            store?.remove(object)
        }
    }

    public func save() throws {
        changing {
            for object in insertedObjects.union(updated) { object.willSave() }
            for object in insertedObjects.union(updated) {
                object.committed = object.values
                object.isInserted = false
                object.isUpdated = false
                object.didSave()
            }
            insertedObjects = []
            deletedObjects = []
            updated = []
        }
        NotificationCenter.default.post(name: .NSManagedObjectContextDidSave, object: self)
    }

    public func rollback() {
        changing {
            for object in insertedObjects { store?.remove(object); object.isDeleted = true }
            for object in deletedObjects { store?.add(object); object.isDeleted = false }
            for object in updated { object.values = object.committed; object.isUpdated = false }
            insertedObjects = []
            deletedObjects = []
            updated = []
        }
    }

    public func reset() { rollback() }
    public func refresh(_ object: NSManagedObject, mergeChanges flag: Bool) {}
    public func refreshAllObjects() {}
    public func mergeChanges(fromContextDidSave notification: Notification) {}
    /// One store in one process: the contexts have its changes already.
    public class func mergeChanges(fromRemoteContextSave changeNotificationData: [AnyHashable: Any], into contexts: [NSManagedObjectContext]) {}

    public func perform(_ block: @escaping () -> Void) { block() }
    public func performAndWait(_ block: () -> Void) { block() }
    public func performAndWait<T>(_ block: () throws -> T) rethrows -> T { try block() }
    public func perform<T>(schedule: ScheduledTaskType = .immediate, _ block: @escaping () throws -> T) async rethrows -> T { try block() }

    public func fetch<T>(_ request: NSFetchRequest<T>) throws -> [T] {
        read()
        guard let name = request.entityName ?? request.entity?.name else { throw NSError(domain: NSCocoaErrorDomain, code: 134060) }
        let entity = model?.entitiesByName[name]
        var objects = (store?.objects(of: name, including: entity) ?? []).filter { !$0.isDeleted }
        if let predicate = request.predicate { objects = objects.filter { predicate.evaluate(with: $0) } }
        if let sorts = request.sortDescriptors, !sorts.isEmpty { objects = SortKeys.sort(objects, by: sorts) }
        if request.fetchOffset > 0 { objects = Array(objects.dropFirst(request.fetchOffset)) }
        if request.fetchLimit > 0 { objects = Array(objects.prefix(request.fetchLimit)) }
        for object in objects { object.awakeFromFetch() }
        if T.self == NSManagedObjectID.self { return objects.map(\.objectID) as! [T] }
        return objects.compactMap { $0 as? T }
    }

    public func count<T>(for request: NSFetchRequest<T>) throws -> Int {
        let counted = request.copy() as! NSFetchRequest<T>
        counted.fetchLimit = 0
        counted.fetchOffset = 0
        return try fetch(counted).count
    }

    /// Runs a batch request. The store is in memory and the context's own, so what it deletes leaves the
    /// context too (on iOS the context keeps its objects until it is told, or reset).
    @discardableResult
    public func execute(_ request: NSPersistentStoreRequest) throws -> NSPersistentStoreResult {
        if let history = request as? NSPersistentHistoryChangeRequest { return NSPersistentHistoryResult(resultType: history.resultType) }
        guard let batch = request as? NSBatchDeleteRequest else { throw NSError(domain: NSCocoaErrorDomain, code: 134060) }
        let objects: [NSManagedObject] = try fetch(batch.fetchRequest.retyped())
        objects.forEach(delete)
        if !objects.isEmpty { try save() }
        let result: Any = switch batch.resultType {
        case .resultTypeStatusOnly: true
        case .resultTypeObjectIDs: objects.map(\.objectID)
        case .resultTypeCount: objects.count
        }
        return NSBatchDeleteResult(result: result, resultType: batch.resultType)
    }

    public func object(with objectID: NSManagedObjectID) -> NSManagedObject {
        guard let object = store?.all.first(where: { $0.objectID === objectID }) else { fatalError("no object with \(objectID)") }
        return object
    }

    public func existingObject(with objectID: NSManagedObjectID) throws -> NSManagedObject {
        guard let object = store?.all.first(where: { $0.objectID === objectID }) else { throw NSError(domain: NSCocoaErrorDomain, code: 133000) }
        return object
    }

    public func registeredObject(for objectID: NSManagedObjectID) -> NSManagedObject? {
        store?.all.first { $0.objectID === objectID }
    }
}

extension NSManagedObject {
    fileprivate func setContext(_ context: NSManagedObjectContext) { managedObjectContext = context }
    fileprivate func _removeInverse(_ key: String, of object: NSManagedObject) {
        guard let relationship = entity.relationshipsByName[key] else { return }
        if relationship.isToMany {
            values[key] = NSSet(array: Self.objects(values[key]).filter { $0 !== object })
        } else if (values[key] as? NSManagedObject) === object {
            values[key] = nil
        }
        willChange.send()
    }
}

extension Notification.Name {
    public static let NSManagedObjectContextDidSave = Notification.Name("NSManagedObjectContextDidSaveNotification")
    public static let NSManagedObjectContextObjectsDidChange = Notification.Name("NSManagedObjectContextObjectsDidChangeNotification")
    public static let NSPersistentStoreRemoteChange = Notification.Name("NSPersistentStoreRemoteChangeNotification")
}

public final class NSMergePolicy: NSObject, @unchecked Sendable {
    public static let error = NSMergePolicy()
    public static let mergeByPropertyStoreTrump = NSMergePolicy()
    public static let mergeByPropertyObjectTrump = NSMergePolicy()
    public static let overwrite = NSMergePolicy()
    public static let rollback = NSMergePolicy()
}
nonisolated(unsafe) public let NSErrorMergePolicy: Any = NSMergePolicy.error
nonisolated(unsafe) public let NSMergeByPropertyStoreTrumpMergePolicy: Any = NSMergePolicy.mergeByPropertyStoreTrump
nonisolated(unsafe) public let NSMergeByPropertyObjectTrumpMergePolicy: Any = NSMergePolicy.mergeByPropertyObjectTrump
nonisolated(unsafe) public let NSOverwriteMergePolicy: Any = NSMergePolicy.overwrite
nonisolated(unsafe) public let NSRollbackMergePolicy: Any = NSMergePolicy.rollback

// MARK: - Fetch requests

open class NSFetchRequest<ResultType>: NSObject, NSCopying {
    public var entityName: String?
    public var entity: NSEntityDescription?
    public var predicate: NSPredicate?
    public var sortDescriptors: [NSSortDescriptor]?
    public var fetchLimit = 0
    public var fetchOffset = 0
    public var fetchBatchSize = 0
    public var returnsObjectsAsFaults = true
    public var includesPropertyValues = true
    public var shouldRefreshRefetchedObjects = false
    public var includesPendingChanges = true
    public var includesSubentities = true
    public var relationshipKeyPathsForPrefetching: [String]?
    public var propertiesToFetch: [Any]?

    public init(entityName: String) {
        self.entityName = entityName
        super.init()
    }
    public override init() { super.init() }

    public func copy(with zone: NSZone? = nil) -> Any {
        let copy = NSFetchRequest<ResultType>()
        copy.entityName = entityName
        copy.entity = entity
        copy.predicate = predicate
        copy.sortDescriptors = sortDescriptors
        copy.fetchLimit = fetchLimit
        copy.fetchOffset = fetchOffset
        return copy
    }

    public func execute() throws -> [ResultType] {
        guard let context = NSPersistentContainer.current?.viewContext else { return [] }
        return try context.fetch(self)
    }
}

// MARK: - Batch requests

open class NSPersistentStoreRequest: NSObject {}
open class NSPersistentStoreResult: NSObject {}

public enum NSBatchDeleteRequestResultType: UInt, Sendable { case resultTypeStatusOnly, resultTypeObjectIDs, resultTypeCount }

open class NSBatchDeleteRequest: NSPersistentStoreRequest {
    public let fetchRequest: NSFetchRequest<NSFetchRequestResult>
    open var resultType: NSBatchDeleteRequestResultType = .resultTypeStatusOnly
    public init(fetchRequest: NSFetchRequest<NSFetchRequestResult>) { self.fetchRequest = fetchRequest }
}

open class NSBatchDeleteResult: NSPersistentStoreResult {
    public let result: Any?
    public let resultType: NSBatchDeleteRequestResultType
    init(result: Any?, resultType: NSBatchDeleteRequestResultType) { self.result = result; self.resultType = resultType }
}

// MARK: - Coordinator and container

/// The objects of one coordinator, by entity, in the order they were inserted.
final class Storage {
    private var byEntity: [String: [NSManagedObject]] = [:]
    var all: [NSManagedObject] { byEntity.values.flatMap { $0 } }
    func add(_ object: NSManagedObject) {
        let name = object.entity.name ?? ""
        if !(byEntity[name] ?? []).contains(where: { $0 === object }) { byEntity[name, default: []].append(object) }
    }
    func remove(_ object: NSManagedObject) { byEntity[object.entity.name ?? ""]?.removeAll { $0 === object } }
    /// An entity's objects, its sub-entities' too.
    func objects(of name: String, including entity: NSEntityDescription?) -> [NSManagedObject] {
        var names = [name]
        if let entity { names += entity.allSubentities.compactMap(\.name) }
        return names.flatMap { byEntity[$0] ?? [] }
    }
}

open class NSPersistentStoreCoordinator: NSObject {
    public let managedObjectModel: NSManagedObjectModel
    let storage = Storage()
    /// The stores added, and the one a container loads (Coordinator.swift).
    public internal(set) var persistentStores: [NSPersistentStore] = []
    public init(managedObjectModel model: NSManagedObjectModel) {
        managedObjectModel = model
        super.init()
    }
    /// The identifier an object's URI names, if the store holds the object.
    public func managedObjectID(forURIRepresentation url: URL) -> NSManagedObjectID? {
        storage.all.first { $0.objectID.uriRepresentation() == url }?.objectID
    }
}

public let NSInMemoryStoreType = "InMemory"
public let NSSQLiteStoreType = "SQLite"
public let NSBinaryStoreType = "Binary"
public let NSPersistentHistoryTrackingKey = "NSPersistentHistoryTrackingKey"
public let NSPersistentStoreRemoteChangeNotificationPostOptionKey = "NSPersistentStoreRemoteChangeNotificationOptionKey"
public let NSMigratePersistentStoresAutomaticallyOption = "NSMigratePersistentStoresAutomaticallyOption"
public let NSInferMappingModelAutomaticallyOption = "NSInferMappingModelAutomaticallyOption"

open class NSPersistentStoreDescription: NSObject {
    /// Kept, and never used: there is no iCloud here.
    open var cloudKitContainerOptions: NSPersistentCloudKitContainerOptions?
    public var url: URL?
    public var type = NSSQLiteStoreType
    public var configuration: String?
    public var isReadOnly = false
    public var shouldAddStoreAsynchronously = false
    public var shouldMigrateStoreAutomatically = true
    public var shouldInferMappingModelAutomatically = true
    public private(set) var options: [String: NSObject] = [:]
    public init(url: URL) { self.url = url; super.init() }
    public override init() { super.init() }
    public func setOption(_ option: NSObject?, forKey key: String) { options[key] = option }
    /// SQLite's settings: kept, and no file is written with them.
    public private(set) var sqlitePragmas: [String: NSObject] = [:]
    public func setValue(_ value: NSObject?, forPragmaNamed name: String) { sqlitePragmas[name] = value }
    public var timeout: TimeInterval = 240
}

open class NSPersistentContainer: NSObject {
    nonisolated(unsafe) static var current: NSPersistentContainer?
    public let name: String
    public let managedObjectModel: NSManagedObjectModel
    public let persistentStoreCoordinator: NSPersistentStoreCoordinator
    public var persistentStoreDescriptions: [NSPersistentStoreDescription]
    public private(set) lazy var viewContext: NSManagedObjectContext = {
        let context = NSManagedObjectContext(concurrencyType: .mainQueueConcurrencyType)
        context.persistentStoreCoordinator = persistentStoreCoordinator
        return context
    }()

    /// The model named so among the app's resources (Model.swift says where they are looked for).
    public convenience init(name: String) {
        guard let model = NSManagedObjectModel.named(name) else { fatalError("No model named \(name) in the app's resources") }
        self.init(name: name, managedObjectModel: model)
    }

    public init(name: String, managedObjectModel model: NSManagedObjectModel) {
        self.name = name
        managedObjectModel = model
        persistentStoreCoordinator = NSPersistentStoreCoordinator(managedObjectModel: model)
        persistentStoreDescriptions = [NSPersistentStoreDescription(url: Self.defaultDirectoryURL().appendingPathComponent("\(name).sqlite"))]
        super.init()
        Self.current = self
    }

    open class func defaultDirectoryURL() -> URL { FileManager.default.temporaryDirectory }

    /// In memory, at once: the completion handler is called before this returns, once per description.
    open func loadPersistentStores(completionHandler block: @escaping (NSPersistentStoreDescription, (any Error)?) -> Void) {
        for description in persistentStoreDescriptions {
            if !persistentStoreCoordinator.persistentStores.contains(where: { $0.url == description.url }) {
                _ = try? persistentStoreCoordinator.addPersistentStore(ofType: description.type, configurationName: description.configuration, at: description.url, options: description.options)
            }
            block(description, nil)
        }
    }

    open func newBackgroundContext() -> NSManagedObjectContext {
        let context = NSManagedObjectContext(concurrencyType: .privateQueueConcurrencyType)
        context.persistentStoreCoordinator = persistentStoreCoordinator
        return context
    }

    open func performBackgroundTask(_ block: @escaping (NSManagedObjectContext) -> Void) { block(newBackgroundContext()) }
    open func performBackgroundTask<T>(_ block: @escaping (NSManagedObjectContext) throws -> T) async rethrows -> T { try block(newBackgroundContext()) }
}

/// The keys of a context's change notifications.
public let NSInsertedObjectsKey = "inserted"
public let NSUpdatedObjectsKey = "updated"
public let NSDeletedObjectsKey = "deleted"
public let NSRefreshedObjectsKey = "refreshed"
public let NSInvalidatedObjectsKey = "invalidated"
public let NSInvalidatedAllObjectsKey = "invalidatedAll"

open class NSPersistentCloudKitContainerOptions: NSObject {
    public let containerIdentifier: String
    public init(containerIdentifier: String) { self.containerIdentifier = containerIdentifier }
}

/// iCloud signed out: the store is local, and no event ever comes.
open class NSPersistentCloudKitContainer: NSPersistentContainer {
    public static let eventChangedNotification = Notification.Name("NSPersistentCloudKitContainerEventChangedNotification")
    public static let eventNotificationUserInfoKey = "event"
    public enum EventType: Int, Sendable { case setup, `import`, export }
    public final class Event: NSObject, @unchecked Sendable {
        public let identifier = UUID()
        public let storeIdentifier = ""
        public let type: EventType = .setup
        public let startDate = Date()
        public let endDate: Date? = nil
        public let succeeded = false
        public let error: (any Error)? = nil
    }
    public func initializeCloudKitSchema(options: Any? = nil) throws {}
}

/// Core Data's bridge to the system's search, which there is none of here: it indexes nothing.
open class NSCoreDataCoreSpotlightDelegate: NSObject {
    public static let indexDidUpdateNotification = Notification.Name("NSCoreDataCoreSpotlightDelegateIndexDidUpdateNotification")
    public private(set) var isIndexingEnabled = false
    public init(forStoreWith description: NSPersistentStoreDescription, coordinator: NSPersistentStoreCoordinator) {}
    open func domainIdentifier() -> String { "" }
    open func indexName() -> String? { nil }
    public func startSpotlightIndexing() { isIndexingEnabled = true }
    public func stopSpotlightIndexing() { isIndexingEnabled = false }
}

public struct NSSnapshotEventType: OptionSet, Sendable {
    public let rawValue: UInt
    public init(rawValue: UInt) { self.rawValue = rawValue }
    public static let undoInsertion = Self(rawValue: 2), undoDeletion = Self(rawValue: 4), undoUpdate = Self(rawValue: 8), rollback = Self(rawValue: 16), refresh = Self(rawValue: 32), mergePolicy = Self(rawValue: 64)
}

/// A generation of the store a context is pinned to: the store in memory has the current one alone.
public final class NSQueryGenerationToken: NSObject, @unchecked Sendable { public class var current: NSQueryGenerationToken { NSQueryGenerationToken() } }
