// SwiftData on Linux (docs/proposals/ios-coredata-swiftdata.md, kind C): a real store, in memory, behind
// the public API an app's views use. The declarations follow the pinned SDK's SwiftData.swiftinterface
// and Apple's documentation; the behaviour is this file's own.
//
//   ModelContainer   the schema's types and one main context; always in memory (a renderer's mount is a
//                    fresh device, and what a frame shows is what the app inserted)
//   ModelContext     insert (with the models a model refers to, as SwiftData inserts them), delete,
//                    fetch and fetchCount through a FetchDescriptor (Foundation's Predicate and
//                    SortDescriptor, offset, limit), save; observable, so a fetch in a view's body
//                    is redone when the context changes
//   @Model           Sources/Device/SwiftDataMacros: the engine's Observation, and PersistentModel
//
// Not kept: schema options (unique, external storage, indices), inverse relationships and delete rules,
// migrations (a plan is taken and never run), history, CloudKit. A model's own properties are observed, so a fetched model that changes
// redraws the view that shows it.
@_exported import Foundation
@_exported import Observation
import AppleAdditions

// MARK: - Macros

@attached(member, names: named(_$observationRegistrar), named(access), named(withMutation))
@attached(memberAttribute)
@attached(extension, conformances: PersistentModel)
public macro Model() = #externalMacro(module: "SwiftDataMacros", type: "PersistentModelMacro")

@attached(peer)
public macro Attribute(_ options: Schema.Attribute.Option..., originalName: String? = nil, hashModifier: String? = nil) =
    #externalMacro(module: "SwiftDataMacros", type: "NoPeerMacro")

@attached(peer)
public macro Relationship(
    _ options: Schema.Relationship.Option..., deleteRule: Schema.Relationship.DeleteRule = .nullify,
    minimumModelCount: Int? = 0, maximumModelCount: Int? = 0, originalName: String? = nil,
    inverse: AnyKeyPath? = nil, hashModifier: String? = nil
) = #externalMacro(module: "SwiftDataMacros", type: "NoPeerMacro")

@attached(peer)
public macro Transient() = #externalMacro(module: "SwiftDataMacros", type: "NoPeerMacro")

@freestanding(declaration)
public macro Unique<T>(_ constraints: [PartialKeyPath<T>]...) = #externalMacro(module: "SwiftDataMacros", type: "NoDeclarationMacro") where T: PersistentModel

@freestanding(declaration)
public macro Index<T>(_ indices: [PartialKeyPath<T>]...) = #externalMacro(module: "SwiftDataMacros", type: "NoDeclarationMacro") where T: PersistentModel

@attached(member, names: named(modelExecutor), named(modelContainer), named(init))
@attached(extension, conformances: ModelActor)
public macro ModelActor() = #externalMacro(module: "SwiftDataMacros", type: "ModelActorMacro")

// MARK: - Models

/// A model `@Model` made: a class whose identity is its object, observed as `@Observable` is.
public protocol PersistentModel: AnyObject, Observable, Hashable, Identifiable {}

/// A model's identity in its store.
public struct PersistentIdentifier: Hashable, Comparable, Codable, Sendable, CustomStringConvertible {
    let number: Int
    public static func < (lhs: Self, rhs: Self) -> Bool { lhs.number < rhs.number }
    public var description: String { "PersistentIdentifier(\(number))" }
}
extension PersistentIdentifier: Identifiable {
    /// What tells it from the others of its store: nothing in it is an app's to read.
    public struct ID: Hashable, Sendable, CustomStringConvertible {
        let number: Int
        public var description: String { "ID(\(number))" }
    }
    public var id: ID { ID(number: number) }
}

extension PersistentModel {
    public var persistentModelID: PersistentIdentifier { Store.identifier(of: self) }
    public var id: PersistentIdentifier { persistentModelID }
    public static func == (lhs: Self, rhs: Self) -> Bool { lhs === rhs }
    public func hash(into hasher: inout Hasher) { hasher.combine(ObjectIdentifier(self)) }
    /// The context the model was inserted into; nil before, and after it is deleted.
    public var modelContext: ModelContext? { Store.context(of: self) }
    public var isDeleted: Bool { Store.isDeleted(self) }
    public var hasChanges: Bool { modelContext?.hasChanges ?? false }
}

/// What the store knows of each model object, by identity.
enum Store {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var numbers: [ObjectIdentifier: Int] = [:]
    nonisolated(unsafe) private static var contexts: [ObjectIdentifier: Weak] = [:]
    nonisolated(unsafe) private static var deleted: Set<ObjectIdentifier> = []
    nonisolated(unsafe) private static var next = 1
    final class Weak { weak var context: ModelContext?; init(_ c: ModelContext) { context = c } }

    static func identifier(of model: AnyObject) -> PersistentIdentifier {
        lock.lock(); defer { lock.unlock() }
        let key = ObjectIdentifier(model)
        if let n = numbers[key] { return PersistentIdentifier(number: n) }
        defer { next += 1 }
        numbers[key] = next
        return PersistentIdentifier(number: next)
    }
    static func context(of model: AnyObject) -> ModelContext? {
        lock.lock(); defer { lock.unlock() }
        return contexts[ObjectIdentifier(model)]?.context
    }
    static func attach(_ model: AnyObject, to context: ModelContext?) {
        lock.lock(); defer { lock.unlock() }
        let key = ObjectIdentifier(model)
        contexts[key] = context.map(Weak.init)
        if context == nil { deleted.insert(key) } else { deleted.remove(key) }
    }
    static func isDeleted(_ model: AnyObject) -> Bool {
        lock.lock(); defer { lock.unlock() }
        return deleted.contains(ObjectIdentifier(model))
    }
}

// MARK: - Schema

public final class Schema: Hashable {
    public let entities: [String]
    let types: [any PersistentModel.Type]
    public init(_ types: [any PersistentModel.Type], version: Version = Version(1, 0, 0)) {
        self.types = types
        entities = types.map { String(describing: $0) }
        self.version = version
    }
    public convenience init(_ types: any PersistentModel.Type..., version: Version = Version(1, 0, 0)) {
        self.init(types, version: version)
    }
    public convenience init(versionedSchema: any VersionedSchema.Type) {
        self.init(versionedSchema.models, version: versionedSchema.versionIdentifier)
    }
    public var version: Version
    public static func == (lhs: Schema, rhs: Schema) -> Bool { lhs.entities == rhs.entities }
    public func hash(into hasher: inout Hasher) { hasher.combine(entities) }

    public struct Version: Hashable, Comparable, Codable, Sendable, CustomStringConvertible {
        public let major: Int, minor: Int, patch: Int
        public init(_ major: Int, _ minor: Int, _ patch: Int) { self.major = major; self.minor = minor; self.patch = patch }
        public var description: String { "\(major).\(minor).\(patch)" }
        public static func < (lhs: Version, rhs: Version) -> Bool { (lhs.major, lhs.minor, lhs.patch) < (rhs.major, rhs.minor, rhs.patch) }
    }

    public enum Attribute {
        public struct Option: Hashable, Sendable {
            let name: String
            public static let unique = Option(name: "unique")
            public static let externalStorage = Option(name: "externalStorage")
            public static let allowsCloudEncryption = Option(name: "allowsCloudEncryption")
            public static let preserveValueOnDeletion = Option(name: "preserveValueOnDeletion")
            public static let ephemeral = Option(name: "ephemeral")
            public static let spotlight = Option(name: "spotlight")
        }
    }

    public enum Relationship {
        public struct Option: Hashable, Sendable {
            let name: String
            public static let unique = Option(name: "unique")
        }
        public enum DeleteRule: String, Codable, Sendable { case noAction, nullify, cascade, deny }
    }
}

// MARK: - Versions

/// The models of one version of an app's store.
public protocol VersionedSchema {
    static var models: [any PersistentModel.Type] { get }
    static var versionIdentifier: Schema.Version { get }
}

/// What takes a store from one version to the next. The store here is new at every launch: no stage ever runs.
public protocol SchemaMigrationPlan {
    static var schemas: [any VersionedSchema.Type] { get }
    static var stages: [MigrationStage] { get }
}

public enum MigrationStage {
    case lightweight(fromVersion: any VersionedSchema.Type, toVersion: any VersionedSchema.Type)
    case custom(fromVersion: any VersionedSchema.Type, toVersion: any VersionedSchema.Type, willMigrate: ((_ context: ModelContext) throws -> Void)?, didMigrate: ((_ context: ModelContext) throws -> Void)?)
}

// MARK: - Container

public struct ModelConfiguration: Identifiable, Hashable {
    public var id: URL { url }
    public let name: String
    public let url: URL
    public let groupContainer: GroupContainer
    public let cloudKitDatabase: CloudKitDatabase
    public let isStoredInMemoryOnly: Bool
    public let allowsSave: Bool
    public var schema: Schema?
    public init(isStoredInMemoryOnly: Bool = false) { self.init(nil, isStoredInMemoryOnly: isStoredInMemoryOnly) }
    public init(for forTypes: any PersistentModel.Type..., isStoredInMemoryOnly: Bool = false) {
        self.init(nil, schema: Schema(forTypes), isStoredInMemoryOnly: isStoredInMemoryOnly)
    }
    public init(
        _ name: String? = nil, schema: Schema? = nil, isStoredInMemoryOnly: Bool = false, allowsSave: Bool = true,
        groupContainer: GroupContainer = .automatic, cloudKitDatabase: CloudKitDatabase = .automatic
    ) {
        let name = name ?? "default"
        self.init(name, schema, isStoredInMemoryOnly ? URL(fileURLWithPath: "/dev/null") : URL.applicationSupportDirectory.appendingPathComponent("\(name).store"),
                  isStoredInMemoryOnly, allowsSave, groupContainer, cloudKitDatabase)
    }
    public init(_ name: String? = nil, schema: Schema? = nil, url: URL, allowsSave: Bool = true, cloudKitDatabase: CloudKitDatabase = .automatic) {
        self.init(name ?? "default", schema, url, false, allowsSave, .automatic, cloudKitDatabase)
    }
    private init(_ name: String, _ schema: Schema?, _ url: URL, _ inMemory: Bool, _ allowsSave: Bool, _ group: GroupContainer, _ cloud: CloudKitDatabase) {
        self.name = name; self.schema = schema; self.url = url; isStoredInMemoryOnly = inMemory
        self.allowsSave = allowsSave; groupContainer = group; cloudKitDatabase = cloud
    }

    /// Where the store would be synchronized: nowhere, here.
    public struct CloudKitDatabase: Hashable, Sendable {
        let name: String
        public static let automatic = CloudKitDatabase(name: "automatic")
        public static let none = CloudKitDatabase(name: "none")
        public static func `private`(_ privateDBName: String) -> CloudKitDatabase { CloudKitDatabase(name: "private \(privateDBName)") }
    }
    public struct GroupContainer: Hashable, Sendable {
        let name: String
        public static let automatic = GroupContainer(name: "automatic")
        public static let none = GroupContainer(name: "none")
        public static func identifier(_ groupName: String) -> GroupContainer { GroupContainer(name: "identifier \(groupName)") }
    }
}

public final class ModelContainer: Equatable, @unchecked Sendable {
    public let schema: Schema
    public var configurations: Set<ModelConfiguration>
    private var main: ModelContext?

    public let migrationPlan: (any SchemaMigrationPlan.Type)?

    public convenience init(for forTypes: any PersistentModel.Type..., migrationPlan: (any SchemaMigrationPlan.Type)? = nil, configurations: ModelConfiguration...) throws {
        try self.init(for: Schema(forTypes), migrationPlan: migrationPlan, configurations: configurations)
    }
    public convenience init(for givenSchema: Schema, migrationPlan: (any SchemaMigrationPlan.Type)? = nil, configurations: ModelConfiguration...) throws {
        try self.init(for: givenSchema, migrationPlan: migrationPlan, configurations: configurations)
    }
    public init(for givenSchema: Schema, migrationPlan: (any SchemaMigrationPlan.Type)? = nil, configurations: [ModelConfiguration]) throws {
        schema = givenSchema
        self.migrationPlan = migrationPlan
        self.configurations = Set(configurations.isEmpty ? [ModelConfiguration()] : configurations)
    }

    /// The context bound to the main actor, which a view's `modelContext` is.
    @MainActor public var mainContext: ModelContext {
        sharedContext
    }
    /// The one context the store is, which a model actor works on too (its executor is the main actor's).
    public var sharedContext: ModelContext {
        lock.withLock {
            if let main { return main }
            let context = ModelContext(self)
            main = context
            return context
        }
    }
    private let lock = NSLock()

    public func deleteAllData() { main?.removeAll() }
    public func erase() throws { main?.removeAll() }
    public static func == (lhs: ModelContainer, rhs: ModelContainer) -> Bool { lhs === rhs }
}

// MARK: - Fetching

public struct FetchDescriptor<T: PersistentModel> {
    public var predicate: Predicate<T>?
    public var sortBy: [SortDescriptor<T>]
    public var fetchLimit: Int?
    public var fetchOffset: Int?
    public var includePendingChanges: Bool = true
    public var propertiesToFetch: [PartialKeyPath<T>] = []
    public var relationshipKeyPathsForPrefetching: [PartialKeyPath<T>] = []
    public init(predicate: Predicate<T>? = nil, sortBy: [SortDescriptor<T>] = []) {
        self.predicate = predicate
        self.sortBy = sortBy
    }
}

public struct SwiftDataError: Error, Hashable {
    let reason: String
    public static let loadIssueModelContainer = SwiftDataError(reason: "loadIssueModelContainer")
    public static let unsupportedPredicate = SwiftDataError(reason: "unsupportedPredicate")
    public static let unsupportedSortDescriptor = SwiftDataError(reason: "unsupportedSortDescriptor")
}

// MARK: - Context

public final class ModelContext: Equatable, Observable {
    public let container: ModelContainer
    public var autosaveEnabled = true
    /// The models, by type, in the order they were inserted.
    private var models: [ObjectIdentifier: [AnyObject]] = [:]
    private var pending = 0
    /// Bumped on every insert, delete or save: what a fetch reads, so a view redoes it.
    private var generation = 0
    private let registrar = ObservationRegistrar()

    public init(_ container: ModelContainer) { self.container = container }

    public var hasChanges: Bool {
        registrar.access(self, keyPath: \.generation)
        return pending > 0
    }
    /// What was inserted and deleted since the last save. (A change to a model is not told: SwiftData's would list it.)
    public private(set) var insertedModelsArray: [any PersistentModel] = []
    public private(set) var deletedModelsArray: [any PersistentModel] = []
    public var changedModelsArray: [any PersistentModel] { [] }

    public func insert<T: PersistentModel>(_ model: T) {
        changing {
            var seen = Set<ObjectIdentifier>()
            add(model, seen: &seen)
        }
    }

    /// A model and those it refers to (its relationships), as SwiftData inserts them.
    private func add(_ model: AnyObject, seen: inout Set<ObjectIdentifier>) {
        guard seen.insert(ObjectIdentifier(model)).inserted else { return }
        let type = ObjectIdentifier(Swift.type(of: model))
        if Store.context(of: model) !== self {
            models[type, default: []].append(model)
            Store.attach(model, to: self)
            if let model = model as? any PersistentModel { insertedModelsArray.append(model) }
        }
        for child in Mirror(reflecting: model).children {
            for related in Self.models(in: child.value) { add(related, seen: &seen) }
        }
    }

    private static func models(in value: Any) -> [AnyObject] {
        if let model = value as? any PersistentModel { return [model] }
        let mirror = Mirror(reflecting: value)
        switch mirror.displayStyle {
        case .optional, .collection, .set: return mirror.children.flatMap { models(in: $0.value) }
        default: return []
        }
    }

    public func delete<T: PersistentModel>(_ model: T) {
        changing {
            let type = ObjectIdentifier(T.self)
            models[type]?.removeAll { $0 === model }
            Store.attach(model, to: nil)
            deletedModelsArray.append(model)
        }
    }

    public func delete<T: PersistentModel>(model: T.Type, where predicate: Predicate<T>? = nil, includeSubclasses: Bool = true) throws {
        for model in try fetch(FetchDescriptor(predicate: predicate)) { delete(model) }
    }

    public func save() throws {
        registrar.withMutation(of: self, keyPath: \.generation) {
            pending = 0
            insertedModelsArray = []
            deletedModelsArray = []
            generation += 1
        }
    }

    /// The changes made in the block, then saved.
    public func transaction(block: () throws -> Void) throws {
        try block()
        try save()
    }

    public func rollback() {}
    public var undoManager: UndoManager?
    public func processPendingChanges() {}

    public func fetch<T: PersistentModel>(_ descriptor: FetchDescriptor<T>) throws -> [T] {
        registrar.access(self, keyPath: \.generation)
        var found = (models[ObjectIdentifier(T.self)] ?? []).compactMap { $0 as? T }
        if let predicate = descriptor.predicate { found = try found.filter { try predicate.evaluate($0) } }
        if !descriptor.sortBy.isEmpty { found.sort(using: descriptor.sortBy) }
        if let offset = descriptor.fetchOffset { found = Array(found.dropFirst(offset)) }
        if let limit = descriptor.fetchLimit { found = Array(found.prefix(limit)) }
        return found
    }

    public func fetchCount<T: PersistentModel>(_ descriptor: FetchDescriptor<T>) throws -> Int {
        var counted = descriptor
        counted.fetchLimit = nil
        counted.fetchOffset = nil
        return try fetch(counted).count
    }

    public func fetchIdentifiers<T: PersistentModel>(_ descriptor: FetchDescriptor<T>) throws -> [PersistentIdentifier] {
        try fetch(descriptor).map(\.persistentModelID)
    }

    /// The model with an identifier, if the context has it.
    public func model(for persistentModelID: PersistentIdentifier) -> any PersistentModel {
        guard let found = registeredModel(for: persistentModelID) else { fatalError("no model with \(persistentModelID) in this context") }
        return found
    }

    public func registeredModel<T: PersistentModel>(for persistentModelID: PersistentIdentifier) -> T? {
        registeredModel(for: persistentModelID) as? T
    }

    private func registeredModel(for id: PersistentIdentifier) -> (any PersistentModel)? {
        for list in models.values { for model in list { if let m = model as? any PersistentModel, Store.identifier(of: m) == id { return m } } }
        return nil
    }

    func removeAll() {
        changing {
            for list in models.values { for model in list { Store.attach(model, to: nil) } }
            models = [:]
        }
    }

    private func changing(_ body: () -> Void) {
        registrar.withMutation(of: self, keyPath: \.generation) {
            body()
            generation += 1
            pending += 1
        }
    }

    public static func == (lhs: ModelContext, rhs: ModelContext) -> Bool { lhs === rhs }
}

// MARK: - Actors

public protocol ModelExecutor: Executor {
    var modelContext: ModelContext { get }
}
public protocol SerialModelExecutor: ModelExecutor, SerialExecutor {}

/// The store is one context, the main actor's: an actor on it runs there too, so that nothing reads it while another
/// writes.
public final class DefaultSerialModelExecutor: SerialModelExecutor, @unchecked Sendable {
    public let modelContext: ModelContext
    public init(modelContext: ModelContext) { self.modelContext = modelContext }
    public func enqueue(_ job: consuming ExecutorJob) { MainActor.shared.enqueue(UnownedJob(job)) }
    public func asUnownedSerialExecutor() -> UnownedSerialExecutor { MainActor.sharedUnownedExecutor }
}

public protocol ModelActor: Actor {
    nonisolated var modelContainer: ModelContainer { get }
    nonisolated var modelExecutor: any ModelExecutor { get }
}
extension ModelActor {
    public nonisolated var unownedExecutor: UnownedSerialExecutor { MainActor.sharedUnownedExecutor }
    public var modelContext: ModelContext { modelExecutor.modelContext }
    public subscript<T: PersistentModel>(id: PersistentIdentifier, as type: T.Type) -> T? { modelContext.registeredModel(for: id) }
}
