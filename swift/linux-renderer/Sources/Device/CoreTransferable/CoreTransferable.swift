// CoreTransferable, by hand: how a type says what it is copied, dragged or shared as. The representations are
// real (a value exports its data and is made from data); nothing on Linux drags or shares them.
@_exported import UniformTypeIdentifiers
import AppleAdditions
import Foundation

public protocol TransferRepresentation<Item>: Sendable {
    associatedtype Item: Transferable
    func _export(_ item: Item) async throws -> Data?
    func _import(_ data: Data) async throws -> Item?
}
public protocol Transferable {
    // Of this very type, though the protocol does not say so: `some TransferRepresentation` hides its Item.
    associatedtype Representation: TransferRepresentation
    @TransferRepresentationBuilder<Self> static var transferRepresentation: Representation { get }
}
extension Transferable {
    /// What the value is as data, by its first representation that says.
    public static func _export(_ value: Self) async throws -> Data? { try await transferRepresentation._export(value as! Representation.Item) }
    public static func _import(_ data: Data) async throws -> Self? { try await transferRepresentation._import(data) as! Self? }
}
@resultBuilder public struct TransferRepresentationBuilder<Item: Transferable> {
    public static func buildExpression<R: TransferRepresentation>(_ r: R) -> R where R.Item == Item { r }
    public static func buildBlock<R: TransferRepresentation>(_ r: R) -> R where R.Item == Item { r }
    public static func buildPartialBlock<R: TransferRepresentation>(first: R) -> R where R.Item == Item { first }
    public static func buildPartialBlock<A: TransferRepresentation, B: TransferRepresentation>(accumulated: A, next: B) -> _TransferPair<A, B> where A.Item == Item, B.Item == Item { _TransferPair(a: accumulated, b: next) }
}
public struct _TransferPair<A: TransferRepresentation, B: TransferRepresentation>: TransferRepresentation where A.Item == B.Item {
    let a: A, b: B
    public func _export(_ item: A.Item) async throws -> Data? { if let d = try await a._export(item) { return d }; return try await b._export(item) }
    public func _import(_ data: Data) async throws -> A.Item? { if let i = try? await a._import(data) { return i }; return try await b._import(data) }
}
public struct DataRepresentation<Item: Transferable>: TransferRepresentation {
    let out: (@Sendable (Item) async throws -> Data)?, into: (@Sendable (Data) async throws -> Item)?
    public init(contentType: UTType, exporting: @escaping @Sendable (Item) async throws -> Data, importing: @escaping @Sendable (Data) async throws -> Item) { out = exporting; into = importing }
    public init(exportedContentType: UTType, exporting: @escaping @Sendable (Item) async throws -> Data) { out = exporting; into = nil }
    public init(importedContentType: UTType, importing: @escaping @Sendable (Data) async throws -> Item) { out = nil; into = importing }
    public func _export(_ item: Item) async throws -> Data? { try await out?(item) }
    public func _import(_ data: Data) async throws -> Item? { try await into?(data) }
}
public struct SentTransferredFile: Sendable { public let file: URL, allowAccessingOriginalFile: Bool; public init(_ file: URL, allowAccessingOriginalFile: Bool = false) { self.file = file; self.allowAccessingOriginalFile = allowAccessingOriginalFile } }
public struct ReceivedTransferredFile: Sendable { public let file: URL, isOriginalFile: Bool }
public struct FileRepresentation<Item: Transferable>: TransferRepresentation {
    let out: (@Sendable (Item) async throws -> SentTransferredFile)?, into: (@Sendable (ReceivedTransferredFile) async throws -> Item)?
    public init(contentType: UTType, shouldAttemptToOpenInPlace: Bool = false, exporting: @escaping @Sendable (Item) async throws -> SentTransferredFile, importing: @escaping @Sendable (ReceivedTransferredFile) async throws -> Item) { out = exporting; into = importing }
    public init(exportedContentType: UTType, shouldAllowToOpenInPlace: Bool = false, exporting: @escaping @Sendable (Item) async throws -> SentTransferredFile) { out = exporting; into = nil }
    public init(importedContentType: UTType, shouldAttemptToOpenInPlace: Bool = false, importing: @escaping @Sendable (ReceivedTransferredFile) async throws -> Item) { out = nil; into = importing }
    public func _export(_ item: Item) async throws -> Data? { guard let out else { return nil }; return try Data(contentsOf: try await out(item).file) }
    public func _import(_ data: Data) async throws -> Item? { guard let into else { return nil }; let f = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString); try data.write(to: f); return try await into(ReceivedTransferredFile(file: f, isOriginalFile: false)) }
}
public struct CodableRepresentation<Item: Transferable & Codable>: TransferRepresentation {
    public init(contentType: UTType) {}
    public init(for itemType: Item.Type = Item.self, contentType: UTType) {}
    public func _export(_ item: Item) async throws -> Data? { try JSONEncoder().encode(item) }
    public func _import(_ data: Data) async throws -> Item? { try JSONDecoder().decode(Item.self, from: data) }
}
public struct ProxyRepresentation<Item: Transferable, Proxy: Transferable>: TransferRepresentation {
    let out: (@Sendable (Item) throws -> Proxy)?, into: (@Sendable (Proxy) throws -> Item)?
    public init(exporting: @escaping @Sendable (Item) throws -> Proxy, importing: @escaping @Sendable (Proxy) throws -> Item) { out = exporting; into = importing }
    public init(exporting: @escaping @Sendable (Item) throws -> Proxy) { out = exporting; into = nil }
    public init(importing: @escaping @Sendable (Proxy) throws -> Item) { out = nil; into = importing }
    public func _export(_ item: Item) async throws -> Data? { guard let out else { return nil }; return try await Proxy._export(out(item)) }
    public func _import(_ data: Data) async throws -> Item? { guard let into, let p = try await Proxy._import(data) else { return nil }; return try into(p) }
}
extension TransferRepresentation {
    public func suggestedFileName(_ name: String) -> Self { self }
    public func suggestedFileName(_ name: @escaping @Sendable (Item) -> String?) -> Self { self }
    public func exportingCondition(_ condition: @escaping @Sendable (Item) -> Bool) -> Self { self }
}
extension Never: TransferRepresentation { public typealias Item = Never; public func _export(_ item: Never) async throws -> Data? { nil }; public func _import(_ data: Data) async throws -> Never? { nil } }
extension Never: Transferable { public static var transferRepresentation: Never { fatalError("Never is not transferred") } }
extension Data: Transferable { public static var transferRepresentation: DataRepresentation<Data> { DataRepresentation<Data>(contentType: .data, exporting: { $0 }, importing: { $0 }) } }
extension String: Transferable { public static var transferRepresentation: DataRepresentation<String> { DataRepresentation<String>(contentType: .plainText, exporting: { Data($0.utf8) }, importing: { String(decoding: $0, as: UTF8.self) }) } }
extension URL: Transferable { public static var transferRepresentation: DataRepresentation<URL> { DataRepresentation<URL>(contentType: .url, exporting: { Data($0.absoluteString.utf8) }, importing: { d in guard let u = URL(string: String(decoding: d, as: UTF8.self)) else { throw URLError(.badURL) }; return u }) } }
extension AttributedString: Transferable { public static var transferRepresentation: DataRepresentation<AttributedString> { DataRepresentation<AttributedString>(contentType: .plainText, exporting: { Data(String($0.characters).utf8) }, importing: { AttributedString(String(decoding: $0, as: UTF8.self)) }) } }
