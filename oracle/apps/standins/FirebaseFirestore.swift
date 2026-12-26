// Cloud Firestore by its public documentation (FirebaseCore.swift says why): a database kept in the app's memory, empty when
// the app starts, whose queries and listeners answer from what the app itself has written.
@_exported import FirebaseCore
import Foundation

public let FirestoreErrorDomain = "FIRFirestoreErrorDomain"
public struct FirestoreErrorCode: Error, Sendable { public enum Code: Int, Sendable { case OK, cancelled, unknown, invalidArgument, deadlineExceeded, notFound, alreadyExists, permissionDenied, resourceExhausted, failedPrecondition, aborted, outOfRange, unimplemented, `internal`, unavailable, dataLoss, unauthenticated }
    public let code: Code; public init(_ code: Code) { self.code = code }; public static let notFound = Code.notFound, permissionDenied = Code.permissionDenied, unavailable = Code.unavailable }
private func missing(_ path: String) -> NSError { NSError(domain: FirestoreErrorDomain, code: 5, userInfo: [NSLocalizedDescriptionKey: "No document to update: \(path)"]) }

public final class Timestamp: NSObject, Codable, @unchecked Sendable {
    public let seconds: Int64, nanoseconds: Int32
    public init(seconds: Int64, nanoseconds: Int32) { self.seconds = seconds; self.nanoseconds = nanoseconds }
    public convenience init(date: Date) { let t = date.timeIntervalSince1970, s = t.rounded(.down); self.init(seconds: Int64(s), nanoseconds: Int32((t - s) * 1e9)) }
    public convenience override init() { self.init(date: Date()) }
    public func dateValue() -> Date { Date(timeIntervalSince1970: Double(seconds) + Double(nanoseconds) / 1e9) }
    public override func isEqual(_ other: Any?) -> Bool { (other as? Timestamp).map { $0.seconds == seconds && $0.nanoseconds == nanoseconds } ?? false }
    public override var hash: Int { seconds.hashValue ^ nanoseconds.hashValue }
}
public final class GeoPoint: NSObject, Codable, @unchecked Sendable {
    public let latitude: Double, longitude: Double
    public init(latitude: Double, longitude: Double) { self.latitude = latitude; self.longitude = longitude }
}
public final class FieldPath: NSObject, @unchecked Sendable { let path: String; public init(_ names: [String]) { path = names.joined(separator: ".") }; public class func documentID() -> FieldPath { FieldPath(["__name__"]) } }
public final class FieldValue: NSObject, @unchecked Sendable {
    enum Kind { case delete, now, union([Any]), remove([Any]), add(Double, whole: Bool) }
    let kind: Kind; init(_ kind: Kind) { self.kind = kind }
    public class func delete() -> FieldValue { .init(.delete) }
    public class func serverTimestamp() -> FieldValue { .init(.now) }
    public class func arrayUnion(_ e: [Any]) -> FieldValue { .init(.union(e)) }
    public class func arrayRemove(_ e: [Any]) -> FieldValue { .init(.remove(e)) }
    public class func increment(_ n: Int64) -> FieldValue { .init(.add(Double(n), whole: true)) }
    public class func increment(_ n: Double) -> FieldValue { .init(.add(n, whole: false)) }
    func applied(to old: Any?) -> Any? {
        switch kind {
        case .delete: nil
        case .now: Timestamp()
        case let .union(e): (old as? [Any] ?? []) + e.filter { x in !(old as? [Any] ?? []).contains { same($0, x) } }
        case let .remove(e): (old as? [Any] ?? []).filter { x in !e.contains { same($0, x) } }
        case let .add(n, whole): whole ? Int(n) + (old as? Int ?? 0) as Any : n + (number(old) ?? 0)
        }
    }
}
private func number(_ v: Any?) -> Double? { v as? Double ?? (v as? Int).map(Double.init) ?? (v as? Int64).map(Double.init) ?? (v as? Float).map(Double.init) ?? (v as? NSNumber)?.doubleValue }
private func date(_ v: Any?) -> Date? { v as? Date ?? (v as? Timestamp)?.dateValue() }
private func same(_ a: Any?, _ b: Any?) -> Bool {
    if let a = a as? DocumentReference, let b = b as? DocumentReference { return a.path == b.path }
    if let a = a as? [String: Any], let b = b as? [String: Any] { return a.count == b.count && a.allSatisfy { k, v in b[k].map { same(v, $0) } ?? false } }
    if let a = a as? [Any], let b = b as? [Any] { return a.count == b.count && zip(a, b).allSatisfy { same($0, $1) } }
    if let a = a as? AnyHashable, let b = b as? AnyHashable, a == b { return true }
    return compare(a, b) == .orderedSame
}
private func compare(_ a: Any?, _ b: Any?) -> ComparisonResult? {
    if let a = a as? String, let b = b as? String { return a == b ? .orderedSame : a < b ? .orderedAscending : .orderedDescending }
    if let a = date(a), let b = date(b) { return a.compare(b) }
    if let a = number(a), let b = number(b) { return a == b ? .orderedSame : a < b ? .orderedAscending : .orderedDescending }
    return nil
}

final class Store: @unchecked Sendable {
    static let shared = Store()
    let lock = NSRecursiveLock(); var documents: [String: [String: Any]] = [:]; var listeners: [ObjectIdentifier: () -> Void] = [:]
    func read(_ path: String) -> [String: Any]? { lock.withLock { documents[path] } }
    func write(_ path: String, _ data: [String: Any]?) { let told = lock.withLock { documents[path] = data; return Array(listeners.values) }; DispatchQueue.main.async { told.forEach { $0() } } }
}
public protocol ListenerRegistration: NSObjectProtocol { func remove() }
private final class Listener: NSObject, ListenerRegistration, @unchecked Sendable {
    func begin(_ tell: @escaping () -> Void) -> Self { Store.shared.lock.withLock { Store.shared.listeners[ObjectIdentifier(self)] = { [self] in _ = self; tell() } }; DispatchQueue.main.async(execute: tell); return self }
    func remove() { Store.shared.lock.withLock { Store.shared.listeners[ObjectIdentifier(self)] = nil } }
}

public enum FirestoreSource: UInt, Sendable { case `default`, server, cache }
public enum ServerTimestampBehavior: Int, Sendable { case none, estimate, previous }
public enum DocumentChangeType: Int, Sendable { case added, modified, removed }
public final class SnapshotMetadata: NSObject, @unchecked Sendable { public let hasPendingWrites = false, isFromCache = true }

open class DocumentSnapshot: NSObject, @unchecked Sendable {
    public let reference: DocumentReference; let fields: [String: Any]?; public let metadata = SnapshotMetadata()
    init(_ reference: DocumentReference, _ fields: [String: Any]?) { self.reference = reference; self.fields = fields }
    public var exists: Bool { fields != nil }
    public var documentID: String { reference.documentID }
    public func data() -> [String: Any]? { fields }
    public func data(with behavior: ServerTimestampBehavior) -> [String: Any]? { fields }
    public func get(_ field: Any) -> Any? { fieldValue(fields, (field as? FieldPath)?.path ?? "\(field)") }
    public subscript(field: String) -> Any? { self.get(field) }
    public func data<T: Decodable>(as type: T.Type, with behavior: ServerTimestampBehavior = .none, decoder: Firestore.Decoder = .init()) throws -> T {
        if fields == nil, let none = (T.self as? any ExpressibleByNilLiteral.Type)?.init(nilLiteral: ()) as? T { return none }
        return try decoder.decode(T.self, from: fields ?? [:], in: reference)
    }
}
private func fieldValue(_ fields: [String: Any]?, _ path: String) -> Any? { path.split(separator: ".").reduce(fields as Any?) { ($0 as? [String: Any])?[String($1)] } }
public final class QueryDocumentSnapshot: DocumentSnapshot, @unchecked Sendable {
    public override func data() -> [String: Any] { fields ?? [:] }
    public override func data(with behavior: ServerTimestampBehavior) -> [String: Any] { fields ?? [:] }
}
public final class DocumentChange: NSObject, @unchecked Sendable {
    public let type: DocumentChangeType, document: QueryDocumentSnapshot, oldIndex: UInt, newIndex: UInt
    init(_ t: DocumentChangeType, _ d: QueryDocumentSnapshot, _ o: Int?, _ n: Int?) { type = t; document = d; oldIndex = UInt(o ?? Int.max); newIndex = UInt(n ?? Int.max) }
}
public final class QuerySnapshot: NSObject, @unchecked Sendable {
    public let query: Query, documents: [QueryDocumentSnapshot], documentChanges: [DocumentChange], metadata = SnapshotMetadata()
    public var isEmpty: Bool { documents.isEmpty }
    public var count: Int { documents.count }
    init(_ q: Query, _ d: [QueryDocumentSnapshot], since old: [QueryDocumentSnapshot]) {
        query = q; documents = d
        let was = Dictionary(old.enumerated().map { ($1.reference.path, $0) }) { a, _ in a }, now = Set(d.map(\.reference.path))
        documentChanges = old.enumerated().filter { !now.contains($1.reference.path) }.map { DocumentChange(.removed, $1, $0, nil) } + d.enumerated().compactMap { i, x in
            guard let o = was[x.reference.path] else { return DocumentChange(.added, x, nil, i) }
            return same(old[o].data(), x.data()) ? nil : DocumentChange(.modified, x, o, i)
        }
    }
}
public enum AggregateSource: UInt, Sendable { case server }
public final class AggregateQuerySnapshot: NSObject, @unchecked Sendable { public let count: NSNumber; init(_ n: Int) { count = NSNumber(value: n) } }
public final class AggregateQuery: NSObject, @unchecked Sendable {
    let query: Query; init(_ q: Query) { query = q }
    public func getAggregation(source: AggregateSource) async throws -> AggregateQuerySnapshot { AggregateQuerySnapshot(query.found().count) }
    public func getAggregation(source: AggregateSource, completion: @escaping (AggregateQuerySnapshot?, Error?) -> Void) { let n = query.found().count; DispatchQueue.main.async { completion(AggregateQuerySnapshot(n), nil) } }
}
public class Filter: NSObject, @unchecked Sendable {
    let holds: (DocumentSnapshot) -> Bool; init(_ h: @escaping (DocumentSnapshot) -> Bool) { holds = h }
    public class func whereField(_ f: String, isEqualTo v: Any) -> Filter { Filter { same($0.get(f), v) } }
    public class func whereField(_ f: String, isNotEqualTo v: Any) -> Filter { Filter { !same($0.get(f), v) } }
    public class func whereField(_ f: String, arrayContains v: Any) -> Filter { Filter { ($0.get(f) as? [Any])?.contains { same($0, v) } ?? false } }
    public class func whereField(_ f: String, in v: [Any]) -> Filter { Filter { d in v.contains { same(d.get(f), $0) } } }
    public class func orFilter(_ l: [Filter]) -> Filter { Filter { d in l.contains { $0.holds(d) } } }
    public class func andFilter(_ l: [Filter]) -> Filter { Filter { d in l.allSatisfy { $0.holds(d) } } }
}

open class Query: NSObject, @unchecked Sendable {
    public let firestore: Firestore; let within: (String) -> Bool; let steps: [([QueryDocumentSnapshot]) -> [QueryDocumentSnapshot]], orders: [(String, Bool)]
    init(_ f: Firestore, _ w: @escaping (String) -> Bool, _ s: [([QueryDocumentSnapshot]) -> [QueryDocumentSnapshot]] = [], _ o: [(String, Bool)] = []) { firestore = f; within = w; steps = s; orders = o }
    func found() -> [QueryDocumentSnapshot] {
        let all = Store.shared.lock.withLock { Store.shared.documents.filter { within($0.key) } }.sorted { $0.key < $1.key }.map { QueryDocumentSnapshot(firestore.document($0.key), $0.value) }
        return steps.reduce(all) { $1($0) }
    }
    private func then(_ step: @escaping ([QueryDocumentSnapshot]) -> [QueryDocumentSnapshot]) -> Query { Query(firestore, within, steps + [step], orders) }
    private func only(_ f: Any, _ holds: @escaping (Any?) -> Bool) -> Query {
        let p = (f as? FieldPath)?.path ?? "\(f)"; return then { $0.filter { holds(p == "__name__" ? $0.documentID : $0.get(p)) } }
    }
    public func whereFilter(_ f: Filter) -> Query { then { $0.filter(f.holds) } }
    public func whereField(_ f: String, isEqualTo v: Any) -> Query { only(f) { same($0, v) } }
    public func whereField(_ f: FieldPath, isEqualTo v: Any) -> Query { only(f) { same($0, v) } }
    public func whereField(_ f: String, isNotEqualTo v: Any) -> Query { only(f) { $0 != nil && !same($0, v) } }
    public func whereField(_ f: String, isLessThan v: Any) -> Query { only(f) { compare($0, v) == .orderedAscending } }
    public func whereField(_ f: String, isLessThanOrEqualTo v: Any) -> Query { only(f) { compare($0, v).map { $0 != .orderedDescending } ?? false } }
    public func whereField(_ f: String, isGreaterThan v: Any) -> Query { only(f) { compare($0, v) == .orderedDescending } }
    public func whereField(_ f: String, isGreaterThanOrEqualTo v: Any) -> Query { only(f) { compare($0, v).map { $0 != .orderedAscending } ?? false } }
    public func whereField(_ f: String, arrayContains v: Any) -> Query { only(f) { ($0 as? [Any])?.contains { same($0, v) } ?? false } }
    public func whereField(_ f: String, arrayContainsAny v: [Any]) -> Query { only(f) { ($0 as? [Any])?.contains { x in v.contains { same(x, $0) } } ?? false } }
    public func whereField(_ f: String, in v: [Any]) -> Query { only(f) { x in v.contains { same(x, $0) } } }
    public func whereField(_ f: FieldPath, in v: [Any]) -> Query { only(f) { x in v.contains { same(x, $0) } } }
    public func whereField(_ f: String, notIn v: [Any]) -> Query { only(f) { x in x != nil && !v.contains { same(x, $0) } } }
    public func whereField(_ f: FieldPath, notIn v: [Any]) -> Query { only(f) { x in x != nil && !v.contains { same(x, $0) } } }
    public func order(by f: String, descending: Bool = false) -> Query {
        let by = orders + [(f, descending)]
        return Query(firestore, within, steps + [{ l in l.filter { $0.get(f) != nil }.sorted { a, b in for (k, down) in by { let c = compare(a.get(k), b.get(k)) ?? .orderedSame; if c != .orderedSame { return (c == .orderedAscending) != down } }; return false } }], by)
    }
    public func limit(to n: Int) -> Query { then { Array($0.prefix(n)) } }
    public func limit(toLast n: Int) -> Query { then { Array($0.suffix(n)) } }
    public func start(afterDocument d: DocumentSnapshot) -> Query { then { l in l.firstIndex { $0.reference.path == d.reference.path }.map { Array(l[($0 + 1)...]) } ?? l } }
    public func start(atDocument d: DocumentSnapshot) -> Query { then { l in l.firstIndex { $0.reference.path == d.reference.path }.map { Array(l[$0...]) } ?? l } }
    public func end(atDocument d: DocumentSnapshot) -> Query { then { l in l.firstIndex { $0.reference.path == d.reference.path }.map { Array(l[...$0]) } ?? l } }
    public var count: AggregateQuery { AggregateQuery(self) }
    public func getDocuments(source: FirestoreSource = .default) async throws -> QuerySnapshot { QuerySnapshot(self, found(), since: []) }
    public func getDocuments(completion: @escaping (QuerySnapshot?, Error?) -> Void) { getDocuments(source: .default, completion: completion) }
    public func getDocuments(source: FirestoreSource, completion: @escaping (QuerySnapshot?, Error?) -> Void) { let s = QuerySnapshot(self, found(), since: []); DispatchQueue.main.async { completion(s, nil) } }
    @discardableResult public func addSnapshotListener(_ listener: @escaping (QuerySnapshot?, Error?) -> Void) -> ListenerRegistration { addSnapshotListener(includeMetadataChanges: false, listener: listener) }
    @discardableResult public func addSnapshotListener(includeMetadataChanges: Bool, listener: @escaping (QuerySnapshot?, Error?) -> Void) -> ListenerRegistration {
        var last: [QueryDocumentSnapshot]?
        return Listener().begin { [self] in let s = QuerySnapshot(self, found(), since: last ?? []); if last != nil, s.documentChanges.isEmpty { return }; last = s.documents; listener(s, nil) }
    }
}
public final class CollectionReference: Query, @unchecked Sendable {
    public let path: String
    public var collectionID: String { String(path.split(separator: "/").last ?? "") }
    public var parent: DocumentReference? { let p = path.split(separator: "/").dropLast(); return p.isEmpty ? nil : firestore.document(p.joined(separator: "/")) }
    init(_ f: Firestore, _ path: String) { let n = path.split(separator: "/").count + 1; self.path = path; super.init(f, { $0.hasPrefix(path + "/") && $0.split(separator: "/").count == n }) }
    public func document() -> DocumentReference { document(String(UUID().uuidString.filter { $0 != "-" }.prefix(20))) }
    public func document(_ id: String) -> DocumentReference { DocumentReference(firestore, "\(path)/\(id)") }
    @discardableResult public func addDocument(data: [String: Any], completion: ((Error?) -> Void)? = nil) -> DocumentReference { let d = document(); d.setData(data, completion: completion); return d }
    @discardableResult public func addDocument<T: Encodable>(from value: T, encoder: Firestore.Encoder = .init(), completion: ((Error?) -> Void)? = nil) throws -> DocumentReference { addDocument(data: try encoder.encode(value), completion: completion) }
}
public final class DocumentReference: NSObject, Codable, @unchecked Sendable {
    public let firestore: Firestore, path: String
    public var documentID: String { String(path.split(separator: "/").last ?? "") }
    public var parent: CollectionReference { CollectionReference(firestore, path.split(separator: "/").dropLast().joined(separator: "/")) }
    init(_ f: Firestore, _ path: String) { firestore = f; self.path = path }
    public init(from decoder: any Swift.Decoder) throws { firestore = .firestore(); path = try decoder.singleValueContainer().decode(String.self) }
    public func encode(to encoder: any Swift.Encoder) throws { var c = encoder.singleValueContainer(); try c.encode(path) }
    public func collection(_ p: String) -> CollectionReference { CollectionReference(firestore, "\(path)/\(p)") }
    func put(_ data: [String: Any], merge: Bool) {
        var now = merge ? Store.shared.read(path) ?? [:] : [:]
        for (k, v) in data { set(&now, k.split(separator: ".").map(String.init)[...], v) }
        Store.shared.write(path, now)
    }
    private func set(_ d: inout [String: Any], _ keys: ArraySlice<String>, _ v: Any) {
        guard let k = keys.first else { return }
        if keys.count == 1 { if let f = v as? FieldValue { d[k] = f.applied(to: d[k]) } else { d[k] = v }; return }
        var inner = d[k] as? [String: Any] ?? [:]; set(&inner, keys.dropFirst(), v); d[k] = inner
    }
    private func tell(_ done: ((Error?) -> Void)?, _ e: Error? = nil) { DispatchQueue.main.async { done?(e) } }
    public func setData(_ data: [String: Any], completion: ((Error?) -> Void)? = nil) { put(data, merge: false); tell(completion) }
    public func setData(_ data: [String: Any], merge: Bool, completion: ((Error?) -> Void)? = nil) { put(data, merge: merge); tell(completion) }
    public func setData(_ data: [String: Any]) async throws { put(data, merge: false) }
    public func setData(_ data: [String: Any], merge: Bool) async throws { put(data, merge: merge) }
    public func setData<T: Encodable>(from value: T, encoder: Firestore.Encoder = .init(), completion: ((Error?) -> Void)? = nil) throws { put(try encoder.encode(value), merge: false); tell(completion) }
    public func setData<T: Encodable>(from value: T, merge: Bool, encoder: Firestore.Encoder = .init(), completion: ((Error?) -> Void)? = nil) throws { put(try encoder.encode(value), merge: merge); tell(completion) }
    public func updateData(_ data: [AnyHashable: Any], completion: ((Error?) -> Void)? = nil) { do { try update(data); tell(completion) } catch { tell(completion, error) } }
    public func updateData(_ data: [AnyHashable: Any]) async throws { try update(data) }
    private func update(_ data: [AnyHashable: Any]) throws { guard Store.shared.read(path) != nil else { throw missing(path) }; put(Dictionary(data.map { (($0.key.base as? FieldPath)?.path ?? "\($0.key.base)", $0.value) }) { $1 }, merge: true) }
    public func delete(completion: ((Error?) -> Void)? = nil) { Store.shared.write(path, nil); tell(completion) }
    public func delete() async throws { Store.shared.write(path, nil) }
    public func getDocument(source: FirestoreSource = .default) async throws -> DocumentSnapshot { DocumentSnapshot(self, Store.shared.read(path)) }
    public func getDocument<T: Decodable>(as type: T.Type) async throws -> T { try await getDocument().data(as: type) }
    public func getDocument(completion: @escaping (DocumentSnapshot?, Error?) -> Void) { getDocument(source: .default, completion: completion) }
    public func getDocument(source: FirestoreSource, completion: @escaping (DocumentSnapshot?, Error?) -> Void) { let s = DocumentSnapshot(self, Store.shared.read(path)); DispatchQueue.main.async { completion(s, nil) } }
    @discardableResult public func addSnapshotListener(_ listener: @escaping (DocumentSnapshot?, Error?) -> Void) -> ListenerRegistration { addSnapshotListener(includeMetadataChanges: false, listener: listener) }
    @discardableResult public func addSnapshotListener(includeMetadataChanges: Bool, listener: @escaping (DocumentSnapshot?, Error?) -> Void) -> ListenerRegistration {
        var last: [String: Any]??
        return Listener().begin { [self] in let now = Store.shared.read(path); if let last, last == nil && now == nil || last != nil && same(last, now) { return }; last = .some(now); listener(DocumentSnapshot(self, now), nil) }
    }
}
public final class WriteBatch: NSObject, @unchecked Sendable {
    private var writes: [() throws -> Void] = []
    @discardableResult public func setData(_ d: [String: Any], forDocument r: DocumentReference, merge: Bool = false) -> WriteBatch { writes.append { r.put(d, merge: merge) }; return self }
    @discardableResult public func setData<T: Encodable>(from v: T, forDocument r: DocumentReference, merge: Bool = false, encoder: Firestore.Encoder = .init()) throws -> WriteBatch { setData(try encoder.encode(v), forDocument: r, merge: merge) }
    @discardableResult public func updateData(_ d: [AnyHashable: Any], forDocument r: DocumentReference) -> WriteBatch { writes.append { r.updateData(d) }; return self }
    @discardableResult public func deleteDocument(_ r: DocumentReference) -> WriteBatch { writes.append { r.delete() }; return self }
    public func commit(completion: ((Error?) -> Void)? = nil) { writes.forEach { try? $0() }; DispatchQueue.main.async { completion?(nil) } }
    public func commit() async throws { try writes.forEach { try $0() } }
}
public final class Transaction: NSObject, @unchecked Sendable {
    public func getDocument(_ r: DocumentReference) throws -> DocumentSnapshot { DocumentSnapshot(r, Store.shared.read(r.path)) }
    @discardableResult public func setData(_ d: [String: Any], forDocument r: DocumentReference, merge: Bool = false) -> Transaction { r.put(d, merge: merge); return self }
    @discardableResult public func updateData(_ d: [AnyHashable: Any], forDocument r: DocumentReference) -> Transaction { r.updateData(d); return self }
    @discardableResult public func deleteDocument(_ r: DocumentReference) -> Transaction { r.delete(); return self }
}
public class FirestoreCacheSettings: NSObject, @unchecked Sendable {}
public final class PersistentCacheSettings: FirestoreCacheSettings, @unchecked Sendable { public init(sizeBytes: NSNumber = 0) {} }
public final class MemoryCacheSettings: FirestoreCacheSettings, @unchecked Sendable { public override init() {} }
public final class FirestoreSettings: NSObject, @unchecked Sendable { public var host = "", isSSLEnabled = true, isPersistenceEnabled = true, cacheSizeBytes: Int64 = 0, cacheSettings: FirestoreCacheSettings = MemoryCacheSettings(), dispatchQueue = DispatchQueue.main }
public let FirestoreCacheSizeUnlimited: Int64 = -1
public final class Firestore: NSObject, @unchecked Sendable {
    private static let one = Firestore()
    public class func firestore() -> Firestore { one }
    public class func firestore(app: FirebaseApp) -> Firestore { one }
    public class func enableLogging(_ on: Bool) {}
    public var settings = FirestoreSettings()
    public func collection(_ path: String) -> CollectionReference { CollectionReference(self, path) }
    public func document(_ path: String) -> DocumentReference { DocumentReference(self, path) }
    public func collectionGroup(_ id: String) -> Query { Query(self) { $0.split(separator: "/").dropLast().last.map(String.init) == id } }
    public func batch() -> WriteBatch { WriteBatch() }
    public func runTransaction(_ body: @escaping (Transaction, NSErrorPointer) -> Any?, completion: @escaping (Any?, Error?) -> Void) { var e: NSError?; let r = body(Transaction(), &e); DispatchQueue.main.async { [e] in completion(r, e) } }
    @discardableResult public func runTransaction(_ body: @escaping (Transaction, NSErrorPointer) -> Any?) async throws -> Any? { var e: NSError?; let r = body(Transaction(), &e); if let e { throw e }; return r }
    public func useEmulator(withHost host: String, port: Int) {}
    public func enableNetwork(completion: ((Error?) -> Void)? = nil) { completion?(nil) }
    public func disableNetwork(completion: ((Error?) -> Void)? = nil) { completion?(nil) }
    public func terminate(completion: ((Error?) -> Void)? = nil) { completion?(nil) }
    public func clearPersistence(completion: ((Error?) -> Void)? = nil) { completion?(nil) }

    /// A value's fields, Firestore's own kinds and dates kept as they are.
    public struct Encoder: Sendable {
        public init() {}
        public func encode<T: Encodable>(_ value: T) throws -> [String: Any] {
            let e = FieldsEncoder(); try value.encode(to: e); return e.box.value as? [String: Any] ?? [:]
        }
    }
    public struct Decoder: Sendable {
        public init() {}
        public func decode<T: Decodable>(_ type: T.Type, from fields: Any, in reference: DocumentReference? = nil) throws -> T { try FieldsDecoder(fields, [], reference).read(type) }
    }
}

// MARK: - A value to fields

private func kept(_ v: Any) -> Any? {
    if let d = v as? Date { return Timestamp(date: d) }
    if let u = v as? URL { return u.absoluteString }
    return v is Timestamp || v is GeoPoint || v is DocumentReference || v is FieldValue || v is Data ? .some(v) : nil
}
private final class Box { var value: Any?; func at(_ key: String?) -> Box { let b = Box(); children.append((key, b)); return b }
    var children: [(String?, Box)] = [], keyed = false
    var result: Any? {
        if let value { return value }
        if listed { return children.compactMap(\.1.result) }
        guard keyed || !children.isEmpty else { return nil }
        var fields: [String: Any] = [:]; for (k, b) in children { if let v = b.result { fields[k!] = v } }
        return fields
    }
    var listed = false }
private final class FieldsEncoder: Swift.Encoder {
    var root = Box(), codingPath: [any CodingKey] = [], userInfo: [CodingUserInfoKey: Any] = [:]
    var box: Box { let b = Box(); b.value = root.result; return b }
    func container<K: CodingKey>(keyedBy: K.Type) -> KeyedEncodingContainer<K> { root.keyed = true; return KeyedEncodingContainer(Keyed<K>(box: root)) }
    func unkeyedContainer() -> any UnkeyedEncodingContainer { root.listed = true; return Listed(box: root) }
    func singleValueContainer() -> any SingleValueEncodingContainer { One(box: root) }
    static func put<T: Encodable>(_ v: T, in b: Box) throws {
        if let k = kept(v) { b.value = k; return }
        if let s = v as? any ServerTimestampValue, s.unset { b.value = FieldValue.serverTimestamp(); return }
        if v is any OwnDocumentID { return }
        let e = FieldsEncoder(); e.root = b; try v.encode(to: e)
    }
    struct Keyed<K: CodingKey>: KeyedEncodingContainerProtocol {
        let box: Box; var codingPath: [any CodingKey] = []
        func encodeNil(forKey k: K) { box.at(k.stringValue).value = NSNull() }
        func encode<T: Encodable>(_ v: T, forKey k: K) throws { try put(v, in: box.at(k.stringValue)) }
        func nestedContainer<N: CodingKey>(keyedBy: N.Type, forKey k: K) -> KeyedEncodingContainer<N> { let b = box.at(k.stringValue); b.keyed = true; return KeyedEncodingContainer(Keyed<N>(box: b)) }
        func nestedUnkeyedContainer(forKey k: K) -> any UnkeyedEncodingContainer { let b = box.at(k.stringValue); b.listed = true; return Listed(box: b) }
        func superEncoder() -> any Swift.Encoder { let e = FieldsEncoder(); e.root = box; return e }
        func superEncoder(forKey k: K) -> any Swift.Encoder { let e = FieldsEncoder(); e.root = box.at(k.stringValue); return e }
    }
    struct Listed: UnkeyedEncodingContainer {
        let box: Box; var codingPath: [any CodingKey] = []; var count: Int { box.children.count }
        func encodeNil() { box.at(nil).value = NSNull() }
        func encode<T: Encodable>(_ v: T) throws { try put(v, in: box.at(nil)) }
        func nestedContainer<N: CodingKey>(keyedBy: N.Type) -> KeyedEncodingContainer<N> { let b = box.at(nil); b.keyed = true; return KeyedEncodingContainer(Keyed<N>(box: b)) }
        func nestedUnkeyedContainer() -> any UnkeyedEncodingContainer { let b = box.at(nil); b.listed = true; return Listed(box: b) }
        func superEncoder() -> any Swift.Encoder { let e = FieldsEncoder(); e.root = box.at(nil); return e }
    }
    struct One: SingleValueEncodingContainer {
        let box: Box; var codingPath: [any CodingKey] = []
        func encodeNil() { box.value = NSNull() }
        func encode(_ v: Bool) { box.value = v }
        func encode(_ v: String) { box.value = v }
        func encode(_ v: Double) { box.value = v }
        func encode(_ v: Float) { box.value = Double(v) }
        func encode(_ v: Int) { box.value = v }
        func encode(_ v: Int8) { box.value = Int(v) }
        func encode(_ v: Int16) { box.value = Int(v) }
        func encode(_ v: Int32) { box.value = Int(v) }
        func encode(_ v: Int64) { box.value = Int(v) }
        func encode(_ v: UInt) { box.value = Int(v) }
        func encode(_ v: UInt8) { box.value = Int(v) }
        func encode(_ v: UInt16) { box.value = Int(v) }
        func encode(_ v: UInt32) { box.value = Int(v) }
        func encode(_ v: UInt64) { box.value = Int(v) }
        func encode<T: Encodable>(_ v: T) throws { try put(v, in: box) }
    }
}

// MARK: - Fields to a value

private struct Key: CodingKey { let stringValue: String, intValue: Int?; init(stringValue s: String) { stringValue = s; intValue = nil }; init(intValue i: Int) { stringValue = "\(i)"; intValue = i } }
private final class FieldsDecoder: Swift.Decoder, SingleValueDecodingContainer {
    let value: Any?, codingPath: [any CodingKey], document: DocumentReference?; var userInfo: [CodingUserInfoKey: Any] = [:]
    init(_ v: Any?, _ p: [any CodingKey], _ d: DocumentReference?) { value = v; codingPath = p; document = d }
    func wrong<T>(_ t: T.Type) -> DecodingError { value == nil ? .valueNotFound(t, .init(codingPath: codingPath, debugDescription: "nothing there")) : .typeMismatch(t, .init(codingPath: codingPath, debugDescription: "is a \(Swift.type(of: value!))")) }
    func read<T: Decodable>(_ t: T.Type) throws -> T {
        if t == Date.self, let d = date(value) as? T { return d }
        if t == Timestamp.self, let d = date(value).map(Timestamp.init(date:)) as? T { return d }
        if t == URL.self, let u = (value as? String).flatMap(URL.init(string:)) as? T { return u }
        if t == Data.self || t == GeoPoint.self || t == DocumentReference.self, let v = value as? T { return v }
        return try T(from: self)
    }
    func container<K: CodingKey>(keyedBy: K.Type) throws -> KeyedDecodingContainer<K> { guard let d = value as? [String: Any] else { throw wrong([String: Any].self) }; return KeyedDecodingContainer(Keyed<K>(fields: d, codingPath: codingPath, document: document)) }
    func unkeyedContainer() throws -> any UnkeyedDecodingContainer { guard let a = value as? [Any] else { throw wrong([Any].self) }; return Listed(items: a, codingPath: codingPath, document: document) }
    func singleValueContainer() -> any SingleValueDecodingContainer { self }
    func decodeNil() -> Bool { value == nil || value is NSNull }
    private func whole<N: FixedWidthInteger>(_ t: N.Type) throws -> N { if !(value is Bool && !(value is NSNumber)), let n = number(value), let v = N(exactly: n) { return v }; throw wrong(t) }
    func decode(_ t: Bool.Type) throws -> Bool { guard let v = value as? Bool else { throw wrong(t) }; return v }
    func decode(_ t: String.Type) throws -> String { guard let v = value as? String else { throw wrong(t) }; return v }
    func decode(_ t: Double.Type) throws -> Double { guard let v = number(value) else { throw wrong(t) }; return v }
    func decode(_ t: Float.Type) throws -> Float { Float(try decode(Double.self)) }
    func decode(_ t: Int.Type) throws -> Int { try whole(t) }
    func decode(_ t: Int8.Type) throws -> Int8 { try whole(t) }
    func decode(_ t: Int16.Type) throws -> Int16 { try whole(t) }
    func decode(_ t: Int32.Type) throws -> Int32 { try whole(t) }
    func decode(_ t: Int64.Type) throws -> Int64 { try whole(t) }
    func decode(_ t: UInt.Type) throws -> UInt { try whole(t) }
    func decode(_ t: UInt8.Type) throws -> UInt8 { try whole(t) }
    func decode(_ t: UInt16.Type) throws -> UInt16 { try whole(t) }
    func decode(_ t: UInt32.Type) throws -> UInt32 { try whole(t) }
    func decode(_ t: UInt64.Type) throws -> UInt64 { try whole(t) }
    func decode<T: Decodable>(_ t: T.Type) throws -> T { try read(t) }
    struct Keyed<K: CodingKey>: KeyedDecodingContainerProtocol {
        let fields: [String: Any]; var codingPath: [any CodingKey]; let document: DocumentReference?
        var allKeys: [K] { fields.keys.compactMap(K.init(stringValue:)) }
        func contains(_ k: K) -> Bool { fields[k.stringValue] != nil }
        func inner(_ k: K) -> FieldsDecoder { FieldsDecoder(fields[k.stringValue], codingPath + [k], document) }
        func decodeNil(forKey k: K) -> Bool { inner(k).decodeNil() }
        func decode<T: Decodable>(_ t: T.Type, forKey k: K) throws -> T {
            if let own = t as? any OwnDocumentID.Type { return try own.init(of: document) as! T }
            if let stamp = t as? any ServerTimestampValue.Type { return stamp.init(read: fields[k.stringValue]) as! T }
            if fields[k.stringValue] == nil { throw DecodingError.keyNotFound(k, .init(codingPath: codingPath, debugDescription: "no \(k.stringValue)")) }
            return try inner(k).read(t)
        }
        func decodeIfPresent<T: Decodable>(_ t: T.Type, forKey k: K) throws -> T? { contains(k) && !decodeNil(forKey: k) ? try decode(t, forKey: k) : nil }
        func nestedContainer<N: CodingKey>(keyedBy t: N.Type, forKey k: K) throws -> KeyedDecodingContainer<N> { try inner(k).container(keyedBy: t) }
        func nestedUnkeyedContainer(forKey k: K) throws -> any UnkeyedDecodingContainer { try inner(k).unkeyedContainer() }
        func superDecoder() -> any Swift.Decoder { FieldsDecoder(fields, codingPath, document) }
        func superDecoder(forKey k: K) -> any Swift.Decoder { inner(k) }
    }
    struct Listed: UnkeyedDecodingContainer {
        let items: [Any]; var codingPath: [any CodingKey]; let document: DocumentReference?; var currentIndex = 0
        var count: Int? { items.count }; var isAtEnd: Bool { currentIndex >= items.count }
        mutating func next() throws -> FieldsDecoder { guard !isAtEnd else { throw DecodingError.valueNotFound(Any.self, .init(codingPath: codingPath, debugDescription: "past the end")) }; defer { currentIndex += 1 }; return FieldsDecoder(items[currentIndex], codingPath + [Key(intValue: currentIndex)], document) }
        mutating func decodeNil() -> Bool { if !isAtEnd, items[currentIndex] is NSNull { currentIndex += 1; return true }; return false }
        mutating func decode<T: Decodable>(_ t: T.Type) throws -> T { try next().read(t) }
        mutating func nestedContainer<N: CodingKey>(keyedBy t: N.Type) throws -> KeyedDecodingContainer<N> { try next().container(keyedBy: t) }
        mutating func nestedUnkeyedContainer() throws -> any UnkeyedDecodingContainer { try next().unkeyedContainer() }
        mutating func superDecoder() throws -> any Swift.Decoder { try next() }
    }
}

// MARK: - The document's own name, and the time it is written at

public protocol DocumentIDWrappable { static func wrap(_ reference: DocumentReference) throws -> Self }
extension String: DocumentIDWrappable { public static func wrap(_ r: DocumentReference) -> String { r.documentID } }
extension DocumentReference: DocumentIDWrappable { public static func wrap(_ r: DocumentReference) -> Self { r as! Self } }
private protocol OwnDocumentID { init(of: DocumentReference?) throws }
@propertyWrapper public struct DocumentID<Value: DocumentIDWrappable & Codable>: Codable, OwnDocumentID {
    public var wrappedValue: Value?
    public init(wrappedValue: Value?) { self.wrappedValue = wrappedValue }
    fileprivate init(of r: DocumentReference?) throws { wrappedValue = try r.map(Value.wrap) }
    public init(from decoder: any Swift.Decoder) throws { let c = try decoder.singleValueContainer(); wrappedValue = c.decodeNil() ? nil : try c.decode(Value.self) }
    public func encode(to encoder: any Swift.Encoder) throws { var c = encoder.singleValueContainer(); if let wrappedValue { try c.encode(wrappedValue) } else { try c.encodeNil() } }
}
extension DocumentID: Equatable where Value: Equatable {}
extension DocumentID: Hashable where Value: Hashable {}
extension DocumentID: Sendable where Value: Sendable {}
public protocol ServerTimestampWrappable { static func wrap(_ t: Timestamp) -> Self }
extension Date: ServerTimestampWrappable { public static func wrap(_ t: Timestamp) -> Date { t.dateValue() } }
extension Timestamp: ServerTimestampWrappable { public static func wrap(_ t: Timestamp) -> Self { t as! Self } }
private protocol ServerTimestampValue { init(read: Any?); var unset: Bool { get } }
@propertyWrapper public struct ServerTimestamp<Value: ServerTimestampWrappable & Codable>: Codable, ServerTimestampValue {
    public var wrappedValue: Value?
    public init(wrappedValue: Value?) { self.wrappedValue = wrappedValue }
    fileprivate var unset: Bool { wrappedValue == nil }
    fileprivate init(read v: Any?) { wrappedValue = date(v).map { Value.wrap(Timestamp(date: $0)) } }
    public init(from decoder: any Swift.Decoder) throws { let c = try decoder.singleValueContainer(); wrappedValue = c.decodeNil() ? nil : try c.decode(Value.self) }
    public func encode(to encoder: any Swift.Encoder) throws { var c = encoder.singleValueContainer(); if let wrappedValue { try c.encode(wrappedValue) } else { try c.encodeNil() } }
}
extension ServerTimestamp: Equatable where Value: Equatable {}
extension ServerTimestamp: Hashable where Value: Hashable {}
extension ServerTimestamp: Sendable where Value: Sendable {}
