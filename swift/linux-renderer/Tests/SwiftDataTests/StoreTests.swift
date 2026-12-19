// SwiftData's store as an app uses it: @Model classes, a container, a context that inserts, fetches
// (filtered, sorted, limited), counts, deletes and saves, and models observed as @Observable ones are.
import SwiftData
import XCTest

@Model final class Trip {
    var name: String
    var days: Int
    @Relationship(deleteRule: .cascade) var stops: [Stop] = []
    @Transient var scratch = 0
    var summary: String { "\(name), \(days) days" }
    init(name: String, days: Int) {
        self.name = name
        self.days = days
    }
}

@Model final class Stop {
    @Attribute(.unique) var city: String
    init(city: String) { self.city = city }
}

final class StoreTests: XCTestCase {
    func testInsertFetchSortFilterCountDelete() throws { try MainActor.assumeIsolated {
        let container = try ModelContainer(for: Trip.self, Stop.self, configurations: ModelConfiguration(isStoredInMemoryOnly: true))
        let context = container.mainContext
        XCTAssertTrue(context === container.mainContext, "one main context")
        for (name, days) in [("Lisbon", 5), ("Kyoto", 9), ("Oslo", 3)] { context.insert(Trip(name: name, days: days)) }
        XCTAssertTrue(context.hasChanges)
        try context.save()
        XCTAssertFalse(context.hasChanges)

        let byName = try context.fetch(FetchDescriptor<Trip>(sortBy: [SortDescriptor(\.name)]))
        XCTAssertEqual(byName.map(\.name), ["Kyoto", "Lisbon", "Oslo"])
        var long = FetchDescriptor<Trip>(predicate: #Predicate { $0.days > 4 }, sortBy: [SortDescriptor(\.days, order: .reverse)])
        XCTAssertEqual(try context.fetch(long).map(\.name), ["Kyoto", "Lisbon"])
        long.fetchLimit = 1
        XCTAssertEqual(try context.fetch(long).map(\.name), ["Kyoto"])
        XCTAssertEqual(try context.fetchCount(long), 2, "a count ignores the limit")

        let oslo = byName[2]
        XCTAssertTrue(oslo.modelContext === context)
        context.delete(oslo)
        XCTAssertTrue(oslo.isDeleted)
        XCTAssertNil(oslo.modelContext)
        XCTAssertEqual(try context.fetchCount(FetchDescriptor<Trip>()), 2)
    } }

    func testInsertingAModelInsertsThoseItRefersTo() throws { try MainActor.assumeIsolated {
        let context = try ModelContainer(for: Trip.self, Stop.self).mainContext
        let trip = Trip(name: "Rail", days: 4)
        trip.stops = [Stop(city: "Lyon"), Stop(city: "Turin")]
        context.insert(trip)
        XCTAssertEqual(try context.fetch(FetchDescriptor<Stop>(sortBy: [SortDescriptor(\.city, order: .reverse)])).map(\.city), ["Turin", "Lyon"])
    } }

    func testModelsAndFetchesAreObserved() throws { try MainActor.assumeIsolated {
        let context = try ModelContainer(for: Trip.self).mainContext
        let trip = Trip(name: "Lisbon", days: 5)
        context.insert(trip)
        var changed = 0
        withObservationTracking { _ = trip.name } onChange: { changed += 1 }
        trip.name = "Porto"
        XCTAssertEqual(changed, 1, "a model's property is observed")
        withObservationTracking { _ = try? context.fetch(FetchDescriptor<Trip>()) } onChange: { changed += 1 }
        context.insert(Trip(name: "Faro", days: 2))
        XCTAssertEqual(changed, 2, "a fetch is redone when the context changes")
        trip.scratch = 1
        XCTAssertEqual(changed, 2, "a transient property is not observed")
        XCTAssertEqual(trip.summary, "Porto, 5 days")
        XCTAssertEqual(Set([trip, trip]).count, 1)
        XCTAssertNotEqual(trip.id, Trip(name: "x", days: 1).id)
    } }
}
