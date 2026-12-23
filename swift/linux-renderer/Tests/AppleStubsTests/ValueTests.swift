// What the hand-written stand-ins compute: public mathematics and Foundation's documented formats.
import AppleAdditions
import CoreData
import Foundation
import MotuCoreGraphics
import MotuSimd
import XCTest

final class ValueTests: XCTestCase {
    func testVectors() {
        XCTAssertEqual(length(SIMD2<Double>(3, 4)), 5)
        XCTAssertEqual(cross(SIMD3<Double>(1, 0, 0), SIMD3<Double>(0, 1, 0)), SIMD3<Double>(0, 0, 1))
        XCTAssertEqual(mix(SIMD2<Float>(0, 0), SIMD2<Float>(2, 4), t: 0.5), SIMD2<Float>(1, 2))
    }

    func testDurations() {
        let formatter = DateComponentsFormatter()
        formatter.allowedUnits = [.hour, .minute]
        formatter.unitsStyle = .abbreviated
        XCTAssertEqual(formatter.string(from: 3_900), "1h 5m")
        formatter.unitsStyle = .positional
        XCTAssertEqual(formatter.string(from: 3_900), "1:05")
    }

    func testAPathContainsItsInside() {
        let path = CGMutablePath()
        path.addEllipse(in: CGRect(x: 0, y: 0, width: 10, height: 10))
        XCTAssertTrue(path.contains(CGPoint(x: 5, y: 5)))
        XCTAssertFalse(path.contains(CGPoint(x: 1, y: 1)))
    }

    func testAStoreHasNoHistoryFromElsewhere() throws {
        let context = NSManagedObjectContext(concurrencyType: .mainQueueConcurrencyType)
        let result = try context.execute(NSPersistentHistoryChangeRequest.fetchHistory(after: nil as NSPersistentHistoryToken?)) as? NSPersistentHistoryResult
        XCTAssertEqual((result?.result as? [NSPersistentHistoryTransaction])?.count, 0)
    }
}
