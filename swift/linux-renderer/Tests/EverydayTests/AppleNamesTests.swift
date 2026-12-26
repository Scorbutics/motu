// The names two hundred more apps asked for: what they get back.
import AppleAdditions
import CloudKit
import Foundation
import HealthKit
import SQLite3
import Testing

@Suite struct AppleNamesTests {
    @Test func aHealthUnitIsReadAndConverted() {
        let pace = HKUnit(from: "count/min")
        #expect(pace == HKUnit.count().unitDivided(by: .minute()))
        #expect(HKQuantity(unit: pace, doubleValue: 60).doubleValue(for: HKUnit.count().unitDivided(by: .second())) == 1)
        #expect(HKQuantity(unit: .meterUnit(with: .kilo), doubleValue: 1.5).doubleValue(for: .meter()) == 1500)
        #expect(!HKQuantity(unit: .meter(), doubleValue: 1).is(compatibleWith: .gram()))
        #expect(HKObjectType.quantityType(forIdentifier: .stepCount)?.identifier == HKQuantityTypeIdentifier.stepCount.rawValue) // (its text is not Apple's)
        #expect(HKObjectType.quantityType(forIdentifier: .stepCount) == HKQuantityType(.stepCount))
        #expect(!HKHealthStore.isHealthDataAvailable())
    }

    @Test func aMeasurementIsWritten() {
        let formatter = AppleAdditions.MeasurementFormatter()
        formatter.locale = Locale(identifier: "en_US")
        formatter.unitOptions = .providedUnit
        #expect(formatter.string(from: Measurement(value: 1500, unit: UnitLength.meters)) == "1,500 m")
        formatter.unitOptions = .naturalScale
        #expect(formatter.string(from: Measurement(value: 1500, unit: UnitLength.meters)) == "1.5 km")
        formatter.unitOptions = []
        #expect(formatter.string(from: Measurement(value: 100, unit: UnitTemperature.celsius)) == "212°F")
    }

    @Test func aDatabaseKeepsItsRows() {
        var db: OpaquePointer?, row: OpaquePointer?
        #expect(sqlite3_open(":memory:", &db) == SQLITE_OK)
        defer { sqlite3_close(db) }
        #expect(sqlite3_exec(db, "create table t(a); insert into t values (41); update t set a = a + 1", nil, nil, nil) == SQLITE_OK)
        #expect(sqlite3_prepare_v2(db, "select a from t", -1, &row, nil) == SQLITE_OK)
        #expect(sqlite3_step(row) == SQLITE_ROW && sqlite3_column_int(row, 0) == 42)
        sqlite3_finalize(row)
    }

    @Test func aCloudRecordKeepsItsFields() {
        let record = CKRecord(recordType: "Note")
        record["title"] = "Milk"
        record["count"] = 3
        #expect(record["title"] as? String == "Milk" && record["count"] as? Int == 3)
        #expect(Set(record.allKeys()) == ["title", "count"])
        #expect(record.value(forKey: "title") as? String == "Milk")
    }

    @Test func aSearchOfICloudEndsWithNothing() async {
        let query = NSMetadataQuery(), queue = OperationQueue()
        query.operationQueue = queue
        await confirmation { ended in
            let watch = NotificationCenter.default.addObserver(forName: .NSMetadataQueryDidFinishGathering, object: query, queue: nil) { _ in ended() }
            #expect(query.start())
            queue.waitUntilAllOperationsAreFinished()
            NotificationCenter.default.removeObserver(watch)
        }
        #expect(query.resultCount == 0)
    }
}
