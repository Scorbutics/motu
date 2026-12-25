// What stands in for the small Apple frameworks written by hand: what an app gets back when it calls them.
import Compression
import Foundation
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
