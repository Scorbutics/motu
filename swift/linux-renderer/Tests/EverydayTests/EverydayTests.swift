// What stands in for the small Apple frameworks written by hand: what an app gets back when it calls them.
import AppleAdditions
import Compression
import Foundation
import FoundationNetworking
import MotuImageIO
import Security
import SwiftData
import Testing

@Suite struct CompressionTests {
    private func pass(_ operation: FilterOperation, _ data: Data, by size: Int) throws -> Data {
        var out = Data()
        let filter = try OutputFilter(operation, using: .zlib, bufferCapacity: 100) { if let part = $0 { out.append(part) } }
        for start in stride(from: 0, to: data.count, by: size) { try filter.write(data[start..<min(start + size, data.count)]) }
        try filter.finalize()
        return out
    }
    private let text = Data(String(repeating: "All the world's a stage, and all the men and women merely players. ", count: 200).utf8)

    @Test func aBufferComesBackAsItWas() {
        let packed = UnsafeMutablePointer<UInt8>.allocate(capacity: text.count), back = UnsafeMutablePointer<UInt8>.allocate(capacity: text.count)
        defer { packed.deallocate(); back.deallocate() }
        let small = text.withUnsafeBytes { compression_encode_buffer(packed, text.count, $0.bindMemory(to: UInt8.self).baseAddress!, text.count, nil, COMPRESSION_ZLIB) }
        #expect(small > 0 && small < text.count / 10)
        #expect(compression_decode_buffer(back, text.count, packed, small, nil, COMPRESSION_ZLIB) == text.count)
        #expect(Data(bytes: back, count: text.count) == text)
        // One that does not fit is no output.
        #expect(text.withUnsafeBytes { compression_encode_buffer(packed, 10, $0.bindMemory(to: UInt8.self).baseAddress!, text.count, nil, COMPRESSION_ZLIB) } == 0)
    }
    @Test func aStreamComesBackAsItWas() throws {
        let packed = try pass(.compress, text, by: 777)
        #expect(packed.count < text.count / 10)
        #expect(try pass(.decompress, packed, by: 7) == text)
        var at = 0
        let input = try InputFilter(.decompress, using: .zlib) { (count: Int) -> Data? in defer { at += count }; return at < packed.count ? packed[at..<min(at + count, packed.count)] : nil }
        var back = Data()
        while let part = try input.readData(ofLength: 1000) { back.append(part) }
        #expect(back == text)
    }
    @Test func whatIsNotThereSaysSo() throws {
        #expect(throws: (any Error).self) { try OutputFilter(.compress, using: .lzfse) { _ in } }
        #expect(throws: (any Error).self) { try pass(.decompress, Data([0xFF, 0xFF, 0xFF, 0xFF]), by: 4) }
    }
}

@Suite struct KeyTests {
    @Test func thereIsNoKeyAndTheAppIsTold() {
        var error: Unmanaged<NSError>?
        #expect(SecKeyCreateRandomKey([:] as NSDictionary, &error) == nil)
        #expect(error?.takeRetainedValue().code == Int(errSecUnimplemented))
        #expect(SecAccessControlCreateWithFlags(nil, kSecAttrAccessibleWhenUnlocked, .userPresence, nil) != nil)
    }
}

@Suite struct VersionTests {
    @Model final class Note { var text = ""; init(_ text: String) { self.text = text } }
    enum First: VersionedSchema { static let versionIdentifier = Schema.Version(1, 0, 0); static var models: [any PersistentModel.Type] { [Note.self] } }
    enum Second: VersionedSchema { static let versionIdentifier = Schema.Version(1, 2, 0); static var models: [any PersistentModel.Type] { [Note.self] } }
    enum Plan: SchemaMigrationPlan {
        static var schemas: [any VersionedSchema.Type] { [First.self, Second.self] }
        static var stages: [MigrationStage] { [.lightweight(fromVersion: First.self, toVersion: Second.self)] }
    }
    @Test @MainActor func aPlanIsTakenAndTheChangesAreTold() throws {
        #expect(First.versionIdentifier < Second.versionIdentifier)
        let container = try ModelContainer(for: Schema(versionedSchema: Second.self), migrationPlan: Plan.self, configurations: ModelConfiguration(isStoredInMemoryOnly: true, cloudKitDatabase: .none))
        #expect(container.schema.version == Second.versionIdentifier)
        let context = container.mainContext, note = Note("a")
        context.insert(note)
        #expect(context.insertedModelsArray.count == 1)
        try context.save()
        #expect(context.insertedModelsArray.isEmpty)
        context.delete(note)
        #expect(context.deletedModelsArray.count == 1)
    }
}

@Suite struct DatesInWordsTests {
    private let day = Date(timeIntervalSince1970: 1_700_000_000)

    @Test func theTimeBetweenTwoDates() {
        #expect((day ..< day + 9 * 86400).formatted(.components(style: .wide, fields: [.year, .month, .week, .day])) == "1 week, 2 days")
        #expect((day ..< day).formatted(.components(style: .wide, fields: [.year, .month, .week, .day])) == "0 days")
        #expect((day ..< day + 7500).formatted(.components(style: .narrow, fields: [.hour, .minute])) == "2h 5m")
    }

    @Test func aCalendarsUnitThroughPointers() {
        var start: NSDate?, interval: TimeInterval = 0
        #expect((Calendar(identifier: .gregorian) as NSCalendar).range(of: .hour, start: &start, interval: &interval, for: day))
        #expect(interval == 3600)
        #expect(start.map { ($0 as Date) <= day && ($0 as Date) + 3600 > day } == true)
    }
}

@Suite struct LoadingTests {
    @Test func aClosedSessionGivesAnError() async throws {
        let session = URLSession(configuration: .ephemeral)
        session.invalidateAndCancel()
        await #expect(throws: URLError.self) { _ = try await session.data(from: URL(string: "https://example.invalid")!) }
    }
}

@Suite struct ImageSourceTests {
    /// Two pixels by three.
    private let png = Data(base64Encoded: "iVBORw0KGgoAAAANSUhEUgAAAAIAAAADCAIAAAA2iEnWAAAAEElEQVR4nGP4z8AARAwQCgAf7gP9i18U1AAAAABJRU5ErkJggg==")!

    @Test func anImageOfItsData() throws {
        let source = try #require(CGImageSourceCreateWithData(NSData(data: png), nil))
        #expect(CGImageSourceGetCount(source) == 1)
        #expect(CGImageSourceGetType(source).map { String(describing: $0) } == "public.png")
        let options = NSDictionary(dictionary: [kCGImageSourceCreateThumbnailFromImageAlways: true, kCGImageSourceThumbnailMaxPixelSize: 100])
        let small = try #require(CGImageSourceCreateThumbnailAtIndex(source, 0, options))
        #expect(small.width == 2 && small.height == 3)
        // One the file holds, of a file that holds none.
        #expect(CGImageSourceCreateThumbnailAtIndex(source, 0, nil) == nil)
    }

    @Test func whatIsNoImageIsNoSource() { #expect(CGImageSourceCreateWithData(NSData(data: Data("words".utf8)), nil) == nil) }

    @Test func anImageWritten() throws {
        let source = try #require(CGImageSourceCreateWithData(NSData(data: png), nil)), out = NSMutableData()
        let to = try #require(CGImageDestinationCreateWithData(out, "public.png", 1, nil))
        CGImageDestinationAddImage(to, try #require(CGImageSourceCreateImageAtIndex(source, 0, nil)), nil)
        #expect(CGImageDestinationFinalize(to))
        #expect(Data(referencing: out) == png)
    }
}
