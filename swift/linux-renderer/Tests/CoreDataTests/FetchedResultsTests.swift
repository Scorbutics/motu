// NSFetchedResultsController as apps use it: performFetch, fetchedObjects, a delegate told
// controllerDidChangeContent and handed the erased controller (`controller.fetchedObjects as? [Trip]`),
// sections by a key path, index paths, and the change events Apple documents (insert, delete, move, update).
@testable import CoreData
import XCTest

final class FetchedResultsTests: XCTestCase {
    final class Recorder: NSObject, NSFetchedResultsControllerDelegate {
        var events: [String] = []
        var seen: [String] = []

        func controllerWillChangeContent(_ controller: NSFetchedResultsController<NSFetchRequestResult>) {
            events.append("will")
        }
        func controller(_ controller: NSFetchedResultsController<NSFetchRequestResult>, didChange sectionInfo: NSFetchedResultsSectionInfo, atSectionIndex sectionIndex: Int, for type: NSFetchedResultsChangeType) {
            events.append("section \(type.rawValue) \(sectionInfo.name)@\(sectionIndex)")
        }
        func controller(_ controller: NSFetchedResultsController<NSFetchRequestResult>, didChange anObject: Any, at indexPath: IndexPath?, for type: NSFetchedResultsChangeType, newIndexPath: IndexPath?) {
            let name = (anObject as? Trip)?.name ?? "?"
            let at = indexPath.map { "\($0.section).\($0.row)" } ?? "-"
            let to = newIndexPath.map { "\($0.section).\($0.row)" } ?? "-"
            events.append("\(type.rawValue) \(name) \(at)>\(to)")
        }
        func controllerDidChangeContent(_ controller: NSFetchedResultsController<NSFetchRequestResult>) {
            events.append("did")
            guard let trips = controller.fetchedObjects as? [Trip] else { return }
            seen = trips.compactMap(\.name)
        }
    }

    /// A `momd` as the build plugin writes it, a file, and as an app's own is bundled, a folder.
    func testAModelOfIOSsName() throws {
        let folder = FileManager.default.temporaryDirectory.appendingPathComponent("models-\(UUID())")
        defer { try? FileManager.default.removeItem(at: folder) }
        let source = Data(#"<model><entity name="Trip" representedClassName="Trip"/></model>"#.utf8)
        let version = folder.appendingPathComponent("Folder.momd/Folder.xcdatamodel")
        try FileManager.default.createDirectory(at: version, withIntermediateDirectories: true)
        try source.write(to: version.appendingPathComponent("contents"))
        try source.write(to: folder.appendingPathComponent("File.momd"))
        for name in ["Folder", "File"] {
            let model = NSManagedObjectModel(contentsOf: folder.appendingPathComponent("\(name).momd"))
            XCTAssertEqual(model?.entities.map(\.name), ["Trip"], name)
        }
    }

    func context() -> NSManagedObjectContext {
        let container = NSPersistentContainer(name: "Trips")
        container.persistentStoreDescriptions.first?.url = URL(fileURLWithPath: "/dev/null")
        container.loadPersistentStores { _, error in XCTAssertNil(error) }
        return container.viewContext
    }

    func trip(_ name: String, _ days: Int, booked: Bool = false, in context: NSManagedObjectContext) -> Trip {
        let trip = Trip(context: context)
        trip.name = name
        trip.days = Int16(days)
        trip.booked = booked
        return trip
    }

    func testFetchedObjectsAndChangesToldToTheDelegate() throws {
        let context = context()
        _ = trip("Oslo", 3, in: context)
        let kyoto = trip("Kyoto", 9, in: context)
        let lima = trip("Lima", 4, in: context)
        try context.save()

        let request: NSFetchRequest<Trip> = Trip.fetchRequest()
        request.sortDescriptors = [NSSortDescriptor(key: "days", ascending: true)]
        let controller = NSFetchedResultsController(fetchRequest: request, managedObjectContext: context, sectionNameKeyPath: nil, cacheName: nil)
        XCTAssertNil(controller.fetchedObjects, "nothing before performFetch")
        let recorder = Recorder()
        controller.delegate = recorder
        try controller.performFetch()
        XCTAssertEqual(controller.fetchedObjects?.compactMap(\.name), ["Oslo", "Lima", "Kyoto"])
        XCTAssertEqual(controller.sections?.count, 1)
        XCTAssertEqual(controller.sections?.first?.numberOfObjects, 3)
        XCTAssertEqual(controller.object(at: IndexPath(row: 1, section: 0)).name, "Lima")
        XCTAssertEqual(controller.indexPath(forObject: kyoto), IndexPath(row: 2, section: 0))

        // An insert and an update in place.
        _ = trip("Bern", 1, in: context)
        lima.booked = true
        context.processPendingChanges()
        XCTAssertEqual(recorder.events, ["will", "1 Bern ->0.0", "4 Lima 0.1>0.2", "did"])
        XCTAssertEqual(recorder.seen, ["Bern", "Oslo", "Lima", "Kyoto"], "the erased controller shares the results")

        // A change that reorders is a move; a delete names the old index path.
        recorder.events = []
        kyoto.days = 2
        context.delete(lima)
        context.processPendingChanges()
        XCTAssertEqual(recorder.events, ["will", "2 Lima 0.2>-", "3 Kyoto 0.3>0.1", "did"])
        XCTAssertEqual(controller.fetchedObjects?.compactMap(\.name), ["Bern", "Kyoto", "Oslo"])

        // Nothing the results show changed: the delegate is not told.
        recorder.events = []
        context.processPendingChanges()
        XCTAssertEqual(recorder.events, [])

        // The context tells its controllers on the main queue, without being asked.
        _ = trip("Rome", 7, in: context)
        RunLoop.main.run(until: Date().addingTimeInterval(0.05))
        XCTAssertEqual(recorder.events, ["will", "1 Rome ->0.3", "did"])
    }

    func testSectionsByKeyPath() throws {
        let context = context()
        _ = trip("Oslo", 3, booked: true, in: context)
        _ = trip("Kyoto", 9, in: context)
        _ = trip("Lima", 4, booked: true, in: context)

        let request: NSFetchRequest<Trip> = Trip.fetchRequest()
        request.sortDescriptors = [NSSortDescriptor(key: "booked", ascending: true), NSSortDescriptor(key: "name", ascending: true)]
        let controller = NSFetchedResultsController(fetchRequest: request, managedObjectContext: context, sectionNameKeyPath: "booked", cacheName: nil)
        let recorder = Recorder()
        controller.delegate = recorder
        try controller.performFetch()
        XCTAssertEqual(controller.sections?.map(\.name), ["0", "1"])
        XCTAssertEqual(controller.sections?.map(\.numberOfObjects), [1, 2])
        XCTAssertEqual(controller.object(at: IndexPath(item: 1, section: 1)).name, "Oslo")
        XCTAssertEqual(controller.sectionIndexTitles, ["0", "1"])

        // The last unbooked trip booked: its section goes, and the trip moves to the other.
        (controller.object(at: IndexPath(item: 0, section: 0))).booked = true
        context.processPendingChanges()
        XCTAssertEqual(recorder.events, ["will", "section 2 0@0", "3 Kyoto 0.0>0.0", "did"])
        XCTAssertEqual(controller.sections?.map(\.name), ["1"])
    }

    /// What `@SectionedFetchRequest` hands a view: results in a row with the same identifier, in the sort's order.
    func testResultsInSections() throws {
        let context = context()
        for (name, days, booked) in [("Oslo", 3, true), ("Kyoto", 9, false), ("Lima", 4, false), ("Bern", 1, true)] { _ = trip(name, days, booked: booked, in: context) }
        try context.save()
        let request: NSFetchRequest<Trip> = Trip.fetchRequest()
        request.sortDescriptors = [NSSortDescriptor(key: "booked", ascending: true), NSSortDescriptor(key: "days", ascending: true)]
        let results = SectionedFetchResults(FetchedResults(results: try context.fetch(request), request: request), by: \.booked)
        XCTAssertEqual(results.map(\.id), [false, true])
        XCTAssertEqual(results.map { $0.compactMap(\.name) }, [["Lima", "Kyoto"], ["Bern", "Oslo"]])
        XCTAssertEqual(results[1][1].name, "Oslo")
    }

    func testNoDelegateNoTracking() throws {
        let context = context()
        _ = trip("Oslo", 3, in: context)
        let controller = NSFetchedResultsController(fetchRequest: Trip.fetchRequest() as NSFetchRequest<Trip>, managedObjectContext: context, sectionNameKeyPath: nil, cacheName: nil)
        try controller.performFetch()
        _ = trip("Kyoto", 9, in: context)
        context.processPendingChanges()
        XCTAssertEqual(controller.fetchedObjects?.count, 1, "as documented: without a delegate, changes are not tracked")
        try controller.performFetch()
        XCTAssertEqual(controller.fetchedObjects?.count, 2)
    }
}
