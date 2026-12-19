// The lab's Core Data probe: not a sample. A container of the probe's own model (ProbeModel.xcdatamodeld,
// two classes generated as Xcode generates them, one written by hand with @NSManaged: ProbeMemo.swift),
// filled with two lists, five tasks and two memos, then what a view
// reads of it: a @FetchRequest sorted by a key path, one filtered by a format predicate and sorted by two
// keys, and counts through the environment's context over a relationship and a string operator. Then an
// NSFetchedResultsController on a second store of the same model: its sections by a Boolean and by a
// relationship's key path, and what its delegate is told of an insert, a change and a delete. On
// Linux the store is motu's (docs/proposals/ios-coredata-swiftdata.md); the frame says whether it
// answers as Core Data does.
import CoreData
import SwiftUI

struct CoreDataProbe: View {
    // The model as the package's compiled resource, as an app in a package loads its own.
    static let model = NSManagedObjectModel(contentsOf: Bundle.module.url(forResource: "ProbeModel", withExtension: "momd")!)!
    @State private var container = CoreDataProbe.filled()
    @State private var watched = CoreDataProbeWatcher.lines(in: CoreDataProbe.filled())

    static func filled() -> NSPersistentContainer {
        let container = NSPersistentContainer(name: "ProbeModel", managedObjectModel: model)
        container.persistentStoreDescriptions.first?.url = URL(fileURLWithPath: "/dev/null")
        container.loadPersistentStores { _, _ in }
        let context = container.viewContext
        let home = ProbeList(context: context)
        home.name = "Home"
        let work = ProbeList(context: context)
        work.name = "Work"
        for (title, priority, done, list) in [("Water plants", 1, false, home), ("Send report", 3, false, work),
                                              ("Call Ana", 2, true, home), ("Fix bike", 2, false, home), ("Book room", 1, true, work)] {
            let task = ProbeTask(context: context)
            task.title = title
            task.priority = Int16(priority)
            task.done = done
            task.list = list
        }
        for (text, pinned, list) in [("Buy stamps", true, home), ("Agenda for Monday", false, work)] {
            let memo = ProbeMemo(context: context)
            memo.text = text
            memo.pinned = pinned
            memo.list = list
        }
        try? context.save()
        return container
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            CoreDataProbeTasks().environment(\.managedObjectContext, container.viewContext)
            ForEach(watched, id: \.self) { Text($0) }
        }
        .padding(.bottom)
    }
}

struct CoreDataProbeTasks: View {
    @FetchRequest(sortDescriptors: [NSSortDescriptor(keyPath: \ProbeTask.title, ascending: true)])
    private var tasks: FetchedResults<ProbeTask>
    @FetchRequest(sortDescriptors: [NSSortDescriptor(key: "priority", ascending: false), NSSortDescriptor(key: "title", ascending: true)],
                  predicate: NSPredicate(format: "done == NO"))
    private var open: FetchedResults<ProbeTask>
    @FetchRequest(sortDescriptors: [NSSortDescriptor(key: "text", ascending: true)])
    private var memos: FetchedResults<ProbeMemo>
    @Environment(\.managedObjectContext) private var context

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("\(open.count) of \(tasks.count) open").bold()
            ForEach(tasks) { task in
                Text("\(task.title ?? "") - \(task.list?.name ?? "")\(task.done ? " (done)" : "")")
            }
            Text("By priority").bold()
            ForEach(open) { task in
                Text("\(task.priority) \(task.title ?? "")")
            }
            Text("Home: \(count("list.name == %@", "Home")), with an i: \(count("title CONTAINS[c] %@", "i"))")
            ForEach(memos, id: \.objectID) { memo in
                Text("Memo: \(memo.text ?? "") - \(memo.list?.name ?? "")\(memo.pinned ? " (pinned)" : ""), \(memo.list?.memos?.count ?? 0) in its list")
            }
        }
        .padding()
    }

    private func count(_ format: String, _ argument: String) -> Int {
        let request: NSFetchRequest<ProbeTask> = ProbeTask.fetchRequest()
        request.predicate = NSPredicate(format: format, argument)
        return (try? context.count(for: request)) ?? -1
    }
}

/// An NSFetchedResultsController's sections, and what its delegate is told.
final class CoreDataProbeWatcher: NSObject, NSFetchedResultsControllerDelegate {
    private var told: [String] = []

    static func lines(in container: NSPersistentContainer) -> [String] {
        let context = container.viewContext
        func controller(by keyPath: String, _ sorts: [NSSortDescriptor]) -> NSFetchedResultsController<ProbeTask> {
            let request: NSFetchRequest<ProbeTask> = ProbeTask.fetchRequest()
            request.sortDescriptors = sorts
            return NSFetchedResultsController(fetchRequest: request, managedObjectContext: context, sectionNameKeyPath: keyPath, cacheName: nil)
        }
        func summary(_ controller: NSFetchedResultsController<ProbeTask>) -> String {
            (controller.sections ?? []).map { "\($0.name) \($0.indexTitle ?? "-") \($0.numberOfObjects)" }.joined(separator: ", ")
        }
        let byList = controller(by: "list.name", [NSSortDescriptor(key: "list.name", ascending: true), NSSortDescriptor(key: "title", ascending: true)])
        let byDone = controller(by: "done", [NSSortDescriptor(key: "done", ascending: true), NSSortDescriptor(key: "title", ascending: true)])
        let watcher = CoreDataProbeWatcher()
        byDone.delegate = watcher
        try? byList.performFetch()
        try? byDone.performFetch()
        let before = "By list: \(summary(byList)); by done: \(summary(byDone))"

        let tasks = byDone.fetchedObjects ?? []
        let added = ProbeTask(context: context)
        added.title = "Plan trip"
        tasks.first { $0.title == "Water plants" }?.done = true
        tasks.first { $0.title == "Call Ana" }?.priority = 3
        if let gone = tasks.first(where: { $0.title == "Book room" }) { context.delete(gone) }
        // The controller holds its delegate unowned, as on iOS: the watcher and the store live to the end.
        withExtendedLifetime((watcher, container)) { context.processPendingChanges() }
        return [before, "Told: " + watcher.steady.joined(separator: ", "), "Now by done: \(summary(byDone))"]
    }

    /// What the delegate was told, with moves and updates sorted: iOS tells them in an order that is not
    /// the same from run to run (captures 50498880821 and 50523140832 differ only there), while deletes,
    /// section changes and inserts keep theirs.
    var steady: [String] {
        let loose = told.filter { $0.hasPrefix("3 ") || $0.hasPrefix("4 ") }.sorted()
        var next = loose.makeIterator()
        return told.map { $0.hasPrefix("3 ") || $0.hasPrefix("4 ") ? next.next()! : $0 }
    }

    private func path(_ indexPath: IndexPath?) -> String {
        indexPath.map { "\($0.section).\($0.row)" } ?? "-"
    }

    func controllerWillChangeContent(_ controller: NSFetchedResultsController<NSFetchRequestResult>) {
        told.append("will")
    }

    func controller(_ controller: NSFetchedResultsController<NSFetchRequestResult>, didChange sectionInfo: NSFetchedResultsSectionInfo,
                    atSectionIndex sectionIndex: Int, for type: NSFetchedResultsChangeType) {
        told.append("section \(type.rawValue) \(sectionInfo.name)@\(sectionIndex)")
    }

    func controller(_ controller: NSFetchedResultsController<NSFetchRequestResult>, didChange anObject: Any, at indexPath: IndexPath?,
                    for type: NSFetchedResultsChangeType, newIndexPath: IndexPath?) {
        told.append("\(type.rawValue) \((anObject as? ProbeTask)?.title ?? "?") \(path(indexPath)) to \(path(newIndexPath))")
    }

    func controllerDidChangeContent(_ controller: NSFetchedResultsController<NSFetchRequestResult>) {
        told.append("did \((controller.fetchedObjects as? [ProbeTask])?.count ?? -1)")
    }
}
