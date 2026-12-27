// Core Data in a view, as SwiftUI declares it (Apple's documentation: FetchRequest, FetchedResults,
// EnvironmentValues.managedObjectContext): a view's environment holds a context, and @FetchRequest
// fetches from it in the view's body, so the view redraws when the context changes.
import SwiftUI

extension EnvironmentValues {
    public var managedObjectContext: NSManagedObjectContext {
        get { self[ManagedObjectContextKey.self] }
        set { self[ManagedObjectContextKey.self] = newValue }
    }
}

/// Without a context above the view: one of an empty model, as a view without one finds nothing.
private struct ManagedObjectContextKey: EnvironmentKey {
    nonisolated(unsafe) static let defaultValue: NSManagedObjectContext = {
        let context = NSManagedObjectContext(concurrencyType: .mainQueueConcurrencyType)
        context.persistentStoreCoordinator = NSPersistentStoreCoordinator(managedObjectModel: NSManagedObjectModel())
        return context
    }()
}

@propertyWrapper
public struct FetchRequest<Result>: DynamicProperty {
    @Environment(\.managedObjectContext) private var context
    let request: NSFetchRequest<Result>
    let entityOf: ((NSManagedObjectContext) -> String?)?

    public init(fetchRequest: NSFetchRequest<Result>, animation: Animation? = nil) {
        request = fetchRequest
        entityOf = nil
    }

    public init(fetchRequest: NSFetchRequest<Result>, transaction: Transaction) {
        self.init(fetchRequest: fetchRequest)
    }

    public init(entity: NSEntityDescription, sortDescriptors: [NSSortDescriptor], predicate: NSPredicate? = nil, animation: Animation? = nil) {
        let request = NSFetchRequest<Result>()
        request.entity = entity
        request.entityName = entity.name
        request.sortDescriptors = sortDescriptors
        request.predicate = predicate
        self.init(fetchRequest: request, animation: animation)
    }

    public var wrappedValue: FetchedResults<Result> {
        let request = self.request
        if request.entityName == nil, let name = entityOf?(context) { request.entityName = name }
        return FetchedResults(results: (try? context.fetch(request)) ?? [], request: request)
    }

    public var projectedValue: Self { self }
}

extension FetchRequest where Result: NSManagedObject {
    /// The entity is the one whose objects are of Result's class, in the context's model.
    public init(sortDescriptors: [NSSortDescriptor], predicate: NSPredicate? = nil, animation: Animation? = nil) {
        let request = NSFetchRequest<Result>()
        request.sortDescriptors = sortDescriptors
        request.predicate = predicate
        self.request = request
        entityOf = { $0.model?.entity(for: Result.self)?.name }
    }

    /// (No descriptors at all are NSSortDescriptors.)
    @_disfavoredOverload public init(sortDescriptors: [SortDescriptor<Result>], predicate: NSPredicate? = nil, animation: Animation? = nil) {
        self.init(sortDescriptors: sortDescriptors.map { descriptor in
            let sort = NSSortDescriptor(key: nil, ascending: descriptor.order == .forward)
            SortKeys.comparators[ObjectIdentifier(sort)] = { a, b in
                guard let a = a as? Result, let b = b as? Result else { return .orderedSame }
                // The descriptor's own order, undone: the NSSortDescriptor's ascending applies it again.
                let order = descriptor.compare(a, b)
                return descriptor.order == .forward ? order : (order == .orderedAscending ? .orderedDescending : order == .orderedDescending ? .orderedAscending : .orderedSame)
            }
            return sort
        }, predicate: predicate, animation: animation)
    }
}

public struct FetchedResults<Result>: RandomAccessCollection {
    let results: [Result]
    let request: NSFetchRequest<Result>
    public var startIndex: Int { results.startIndex }
    public var endIndex: Int { results.endIndex }
    public subscript(position: Int) -> Result { results[position] }
    public var nsPredicate: NSPredicate? {
        get { request.predicate }
        nonmutating set { request.predicate = newValue }
    }
    public var nsSortDescriptors: [NSSortDescriptor] {
        get { request.sortDescriptors ?? [] }
        nonmutating set { request.sortDescriptors = newValue }
    }
}

/// A fetch whose results come in sections: those in a row whose `sectionIdentifier` is the same (Apple's documentation:
/// SectionedFetchRequest; the sort must keep a section's together, as with NSFetchedResultsController).
@propertyWrapper
public struct SectionedFetchRequest<SectionIdentifier: Hashable, Result>: DynamicProperty {
    private var plain: FetchRequest<Result>
    private let sectionIdentifier: KeyPath<Result, SectionIdentifier>

    private init(_ plain: FetchRequest<Result>, _ sectionIdentifier: KeyPath<Result, SectionIdentifier>) {
        self.plain = plain
        self.sectionIdentifier = sectionIdentifier
    }

    public init(fetchRequest: NSFetchRequest<Result>, sectionIdentifier: KeyPath<Result, SectionIdentifier>, animation: Animation? = nil) {
        self.init(FetchRequest(fetchRequest: fetchRequest, animation: animation), sectionIdentifier)
    }

    public init(fetchRequest: NSFetchRequest<Result>, sectionIdentifier: KeyPath<Result, SectionIdentifier>, transaction: Transaction) {
        self.init(FetchRequest(fetchRequest: fetchRequest, transaction: transaction), sectionIdentifier)
    }

    public init(entity: NSEntityDescription, sectionIdentifier: KeyPath<Result, SectionIdentifier>, sortDescriptors: [NSSortDescriptor], predicate: NSPredicate? = nil, animation: Animation? = nil) {
        self.init(FetchRequest(entity: entity, sortDescriptors: sortDescriptors, predicate: predicate, animation: animation), sectionIdentifier)
    }

    public var wrappedValue: SectionedFetchResults<SectionIdentifier, Result> {
        SectionedFetchResults(plain.wrappedValue, by: sectionIdentifier)
    }

    public var projectedValue: Self { self }
}

extension SectionedFetchRequest where Result: NSManagedObject {
    public init(sectionIdentifier: KeyPath<Result, SectionIdentifier>, sortDescriptors: [NSSortDescriptor], predicate: NSPredicate? = nil, animation: Animation? = nil) {
        self.init(FetchRequest(sortDescriptors: sortDescriptors, predicate: predicate, animation: animation), sectionIdentifier)
    }

    @_disfavoredOverload public init(sectionIdentifier: KeyPath<Result, SectionIdentifier>, sortDescriptors: [SortDescriptor<Result>], predicate: NSPredicate? = nil, animation: Animation? = nil) {
        self.init(FetchRequest(sortDescriptors: sortDescriptors, predicate: predicate, animation: animation), sectionIdentifier)
    }
}

public struct SectionedFetchResults<SectionIdentifier: Hashable, Result>: RandomAccessCollection {
    public struct Section: Identifiable, RandomAccessCollection {
        public let id: SectionIdentifier
        let results: ArraySlice<Result>
        public var startIndex: Int { 0 }
        public var endIndex: Int { results.count }
        public subscript(position: Int) -> Result { results[results.startIndex + position] }
    }

    let results: FetchedResults<Result>
    let sections: [Section]
    public let sectionIdentifier: KeyPath<Result, SectionIdentifier>

    init(_ results: FetchedResults<Result>, by sectionIdentifier: KeyPath<Result, SectionIdentifier>) {
        self.results = results
        self.sectionIdentifier = sectionIdentifier
        var sections: [Section] = []
        let all = results.results
        var start = 0
        while start < all.count {
            let id = all[start][keyPath: sectionIdentifier]
            let end = all[start...].firstIndex { $0[keyPath: sectionIdentifier] != id } ?? all.count
            sections.append(Section(id: id, results: all[start ..< end]))
            start = end
        }
        self.sections = sections
    }

    public var startIndex: Int { sections.startIndex }
    public var endIndex: Int { sections.endIndex }
    public subscript(position: Int) -> Section { sections[position] }
    public var nsPredicate: NSPredicate? {
        get { results.nsPredicate }
        nonmutating set { results.nsPredicate = newValue }
    }
    public var nsSortDescriptors: [NSSortDescriptor] {
        get { results.nsSortDescriptors }
        nonmutating set { results.nsSortDescriptors = newValue }
    }
}
