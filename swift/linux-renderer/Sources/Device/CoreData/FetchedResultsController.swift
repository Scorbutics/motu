// NSFetchedResultsController, from its public declaration and Apple's documentation: a fetch request's
// results, kept in sections by `sectionNameKeyPath`, and told to a delegate when the context changes them.
//
// Where Linux differs from Objective-C, and how it is met:
// - The delegate's methods are `optional` there; here they are requirements with empty defaults, so an
//   app's own methods satisfy them as written.
// - The delegate is handed `NSFetchedResultsController<NSFetchRequestResult>` even for a typed
//   controller (Objective-C generics are erased). Here that is a second controller sharing the first one's
//   state, so `controller.fetchedObjects as? [Trip]` answers as on iOS.
// - As documented, a controller with no delegate does not track changes, and changes are told once per
//   pass of the main queue (iOS: when the context processes its pending changes, at the end of the event).
import Foundation

public enum NSFetchedResultsChangeType: UInt, @unchecked Sendable {
    case insert = 1
    case delete = 2
    case move = 3
    case update = 4
}

public protocol NSFetchedResultsSectionInfo {
    var name: String { get }
    var indexTitle: String? { get }
    var numberOfObjects: Int { get }
    var objects: [Any]? { get }
}

public protocol NSFetchedResultsControllerDelegate: NSObjectProtocol {
    func controller(_ controller: NSFetchedResultsController<any NSFetchRequestResult>, didChangeContentWith diff: CollectionDifference<NSManagedObjectID>)
    func controller(_ controller: NSFetchedResultsController<any NSFetchRequestResult>, didChange anObject: Any, at indexPath: IndexPath?, for type: NSFetchedResultsChangeType, newIndexPath: IndexPath?)
    func controller(_ controller: NSFetchedResultsController<any NSFetchRequestResult>, didChange sectionInfo: any NSFetchedResultsSectionInfo, atSectionIndex sectionIndex: Int, for type: NSFetchedResultsChangeType)
    func controllerWillChangeContent(_ controller: NSFetchedResultsController<any NSFetchRequestResult>)
    func controllerDidChangeContent(_ controller: NSFetchedResultsController<any NSFetchRequestResult>)
    func controller(_ controller: NSFetchedResultsController<any NSFetchRequestResult>, sectionIndexTitleForSectionName sectionName: String) -> String?
}

extension NSFetchedResultsControllerDelegate {
    public func controller(_ controller: NSFetchedResultsController<any NSFetchRequestResult>, didChangeContentWith diff: CollectionDifference<NSManagedObjectID>) {}
    public func controller(_ controller: NSFetchedResultsController<any NSFetchRequestResult>, didChange anObject: Any, at indexPath: IndexPath?, for type: NSFetchedResultsChangeType, newIndexPath: IndexPath?) {}
    public func controller(_ controller: NSFetchedResultsController<any NSFetchRequestResult>, didChange sectionInfo: any NSFetchedResultsSectionInfo, atSectionIndex sectionIndex: Int, for type: NSFetchedResultsChangeType) {}
    public func controllerWillChangeContent(_ controller: NSFetchedResultsController<any NSFetchRequestResult>) {}
    public func controllerDidChangeContent(_ controller: NSFetchedResultsController<any NSFetchRequestResult>) {}
    public func controller(_ controller: NSFetchedResultsController<any NSFetchRequestResult>, sectionIndexTitleForSectionName sectionName: String) -> String? { nil }
}

struct FetchedSection: NSFetchedResultsSectionInfo {
    let name: String
    let indexTitle: String?
    var list: [AnyObject]
    var numberOfObjects: Int { list.count }
    var objects: [Any]? { list }
}

open class NSFetchedResultsController<ResultType>: NSObject {
    let core: FetchedResultsCore

    public init(fetchRequest: NSFetchRequest<ResultType>, managedObjectContext context: NSManagedObjectContext, sectionNameKeyPath: String?, cacheName name: String?) {
        core = FetchedResultsCore(context: context, sectionNameKeyPath: sectionNameKeyPath, cacheName: name, request: fetchRequest) {
            try context.fetch(fetchRequest).map { $0 as AnyObject }
        }
        super.init()
        core.erased = { [weak self] in self?.erasedView }
    }

    init(core: FetchedResultsCore) {
        self.core = core
        super.init()
    }

    /// This controller as its delegate is handed it.
    private lazy var erasedView: NSFetchedResultsController<any NSFetchRequestResult> =
        (self as? NSFetchedResultsController<any NSFetchRequestResult>) ?? NSFetchedResultsController<any NSFetchRequestResult>(core: core)

    open func performFetch() throws { try core.performFetch() }

    open var fetchRequest: NSFetchRequest<ResultType> { core.request() }
    open var managedObjectContext: NSManagedObjectContext { core.context }
    open var sectionNameKeyPath: String? { core.sectionNameKeyPath }
    open var cacheName: String? { core.cacheName }

    open var delegate: (any NSFetchedResultsControllerDelegate)? {
        get { core.delegate }
        set { core.delegate = newValue }
    }

    open class func deleteCache(withName name: String?) {}

    open var fetchedObjects: [ResultType]? { core.objects?.map { $0 as! ResultType } }

    open func object(at indexPath: IndexPath) -> ResultType {
        guard let sections = core.objects.map({ _ in core.sections }), indexPath.section < sections.count,
              indexPath.item < sections[indexPath.section].list.count else {
            fatalError("NSFetchedResultsController: no object at index \(indexPath.item) in section \(indexPath.section)")
        }
        return sections[indexPath.section].list[indexPath.item] as! ResultType
    }

    open func indexPath(forObject object: ResultType) -> IndexPath? {
        core.indexPath(of: object as AnyObject)
    }

    open func sectionIndexTitle(forSectionName sectionName: String) -> String? {
        FetchedResultsCore.defaultIndexTitle(sectionName)
    }

    open var sectionIndexTitles: [String] {
        var titles: [String] = []
        for section in core.sections { if let title = section.indexTitle, !titles.contains(title) { titles.append(title) } }
        return titles
    }

    open var sections: [any NSFetchedResultsSectionInfo]? {
        core.objects == nil ? nil : core.sections
    }

    open func section(forSectionIndexTitle title: String, at sectionIndex: Int) -> Int {
        core.sections.firstIndex { $0.indexTitle == title } ?? sectionIndex
    }
}

/// The state a typed controller and its erased view share.
final class FetchedResultsCore {
    let context: NSManagedObjectContext
    let sectionNameKeyPath: String?
    let cacheName: String?
    private let original: AnyObject
    private var converted: AnyObject?
    private let fetch: () throws -> [AnyObject]
    weak var delegate: (any NSFetchedResultsControllerDelegate)?
    var erased: () -> NSFetchedResultsController<any NSFetchRequestResult>? = { nil }
    private(set) var objects: [AnyObject]?
    private(set) var sections: [FetchedSection] = []
    private var stamps: [ObjectIdentifier: Int] = [:]
    private var watching = false

    init(context: NSManagedObjectContext, sectionNameKeyPath: String?, cacheName: String?, request: AnyObject, fetch: @escaping () throws -> [AnyObject]) {
        self.context = context
        self.sectionNameKeyPath = sectionNameKeyPath
        self.cacheName = cacheName
        self.original = request
        self.fetch = fetch
    }

    /// The fetch request as `NSFetchRequest<R>`: the one given, or (for the erased view) its copy.
    func request<R>() -> NSFetchRequest<R> {
        if let request = original as? NSFetchRequest<R> { return request }
        if let request = converted as? NSFetchRequest<R> { return request }
        let copy: NSFetchRequest<R> = (original as! RetypedRequest).retyped()
        converted = copy
        return copy
    }

    func performFetch() throws {
        let fetched = try fetch()
        objects = fetched
        sections = group(fetched)
        stamps = Self.stamps(of: fetched)
        if !watching {
            watching = true
            context.watch(self)
        }
    }

    func indexPath(of object: AnyObject) -> IndexPath? {
        for (s, section) in sections.enumerated() {
            if let i = section.list.firstIndex(where: { $0 === object }) { return IndexPath(item: i, section: s) }
        }
        return nil
    }

    static func defaultIndexTitle(_ name: String) -> String? {
        name.first.map { String($0).uppercased() }
    }

    private func sectionName(of object: AnyObject, keyPath: String) -> String {
        guard let value = (object as? NSManagedObject)?.value(forKeyPath: keyPath) else { return "" }
        // As the value's description, Core Data's being an NSNumber's for a number or a Boolean: "1", not "true".
        if let flag = value as? Bool { return flag ? "1" : "0" }
        return value as? String ?? "\(value)"
    }

    private func indexTitle(for name: String) -> String? {
        if let delegate, let controller = erased(),
           let title = delegate.controller(controller, sectionIndexTitleForSectionName: name) { return title }
        return Self.defaultIndexTitle(name)
    }

    /// The objects in sections, in fetch order: a new section where the section name changes (the request
    /// sorts by it first, as Core Data requires).
    private func group(_ objects: [AnyObject]) -> [FetchedSection] {
        guard let keyPath = sectionNameKeyPath else { return [FetchedSection(name: "", indexTitle: nil, list: objects)] }
        var sections: [FetchedSection] = []
        for object in objects {
            let name = sectionName(of: object, keyPath: keyPath)
            if sections.last?.name == name {
                sections[sections.count - 1].list.append(object)
            } else {
                sections.append(FetchedSection(name: name, indexTitle: indexTitle(for: name), list: [object]))
            }
        }
        return sections
    }

    private static func stamps(of objects: [AnyObject]) -> [ObjectIdentifier: Int] {
        var stamps: [ObjectIdentifier: Int] = [:]
        for object in objects { stamps[ObjectIdentifier(object)] = (object as? NSManagedObject)?.changeCount ?? 0 }
        return stamps
    }

    /// The context changed: fetch again, and tell the delegate what moved in the results, if anything did.
    func contextChanged() {
        guard let old = objects, let delegate, let controller = erased() else { return }
        guard let fresh = try? fetch() else { return }
        let oldSections = sections
        let newSections = group(fresh)
        let newStamps = Self.stamps(of: fresh)

        func paths(_ sections: [FetchedSection]) -> [ObjectIdentifier: IndexPath] {
            var paths: [ObjectIdentifier: IndexPath] = [:]
            for (s, section) in sections.enumerated() {
                for (i, object) in section.list.enumerated() { paths[ObjectIdentifier(object)] = IndexPath(item: i, section: s) }
            }
            return paths
        }
        let oldPaths = paths(oldSections), newPaths = paths(newSections)

        let removedSections = oldSections.enumerated().filter { old in !newSections.contains { $0.name == old.element.name } }
        let addedSections = newSections.enumerated().filter { new in !oldSections.contains { $0.name == new.element.name } }
        let deleted = old.filter { newPaths[ObjectIdentifier($0)] == nil }
        let inserted = fresh.filter { oldPaths[ObjectIdentifier($0)] == nil }

        // Of the objects in both, one that changed is moved if its section changed, or if its place among the
        // objects that stayed put (unchanged, in the same section) changed; else it is updated. One that did
        // not change only shifts with the others, and is not told.
        let kept = fresh.filter { oldPaths[ObjectIdentifier($0)] != nil }
        func section(_ object: AnyObject, _ sections: [FetchedSection], _ paths: [ObjectIdentifier: IndexPath]) -> String {
            sections[paths[ObjectIdentifier(object)]!.section].name
        }
        let changed = kept.filter { stamps[ObjectIdentifier($0)] != newStamps[ObjectIdentifier($0)] }
        let resectioned = kept.filter { section($0, oldSections, oldPaths) != section($0, newSections, newPaths) }
        let still = kept.filter { object in !changed.contains { $0 === object } && !resectioned.contains { $0 === object } }
        func place(of object: AnyObject, in list: [AnyObject]) -> Int? {
            list.filter { other in other === object || still.contains { $0 === other } }.firstIndex { $0 === object }
        }
        var moved: [AnyObject] = [], updated: [AnyObject] = []
        for object in kept where changed.contains(where: { $0 === object }) || resectioned.contains(where: { $0 === object }) {
            let isResectioned = resectioned.contains { $0 === object }
            if isResectioned || place(of: object, in: old) != place(of: object, in: fresh) { moved.append(object) } else { updated.append(object) }
        }

        objects = fresh
        sections = newSections
        stamps = newStamps
        guard !removedSections.isEmpty || !addedSections.isEmpty || !deleted.isEmpty || !inserted.isEmpty
              || !moved.isEmpty || !updated.isEmpty else { return }

        // In the oracle's order: deletions, the sections that went and came, insertions, updates, moves.
        delegate.controllerWillChangeContent(controller)
        for object in deleted { delegate.controller(controller, didChange: object, at: oldPaths[ObjectIdentifier(object)], for: .delete, newIndexPath: nil) }
        for (index, section) in removedSections { delegate.controller(controller, didChange: section, atSectionIndex: index, for: .delete) }
        for (index, section) in addedSections { delegate.controller(controller, didChange: section, atSectionIndex: index, for: .insert) }
        for object in inserted { delegate.controller(controller, didChange: object, at: nil, for: .insert, newIndexPath: newPaths[ObjectIdentifier(object)]) }
        for object in updated {
            let id = ObjectIdentifier(object)
            delegate.controller(controller, didChange: object, at: oldPaths[id], for: .update, newIndexPath: newPaths[id])
        }
        for object in moved {
            let id = ObjectIdentifier(object)
            delegate.controller(controller, didChange: object, at: oldPaths[id], for: .move, newIndexPath: newPaths[id])
        }
        let ids = { (objects: [AnyObject]) in objects.compactMap { ($0 as? NSManagedObject)?.objectID } }
        delegate.controller(controller, didChangeContentWith: ids(fresh).difference(from: ids(old)))
        delegate.controllerDidChangeContent(controller)
    }
}

/// A fetch request as the same request of another result type (the erased view's).
protocol RetypedRequest { func retyped<R>() -> NSFetchRequest<R> }

extension NSFetchRequest: RetypedRequest {
    public func retyped<R>() -> NSFetchRequest<R> {
        let copy = NSFetchRequest<R>()
        copy.entityName = entityName
        copy.entity = entity
        copy.predicate = predicate
        copy.sortDescriptors = sortDescriptors
        copy.fetchLimit = fetchLimit
        copy.fetchOffset = fetchOffset
        copy.fetchBatchSize = fetchBatchSize
        copy.includesPendingChanges = includesPendingChanges
        return copy
    }
}
