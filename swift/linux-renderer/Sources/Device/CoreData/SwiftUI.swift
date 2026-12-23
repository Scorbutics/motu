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
