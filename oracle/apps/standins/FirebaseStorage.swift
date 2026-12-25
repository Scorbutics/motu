// Cloud Storage for Firebase by its public documentation (FirebaseCore.swift says why): kept in the app's memory, empty when it starts.
@_exported import FirebaseCore
import Foundation

public let StorageErrorDomain = "FIRStorageErrorDomain"
public enum StorageErrorCode: Int, Error, Sendable { case unknown = -13000, objectNotFound = -13010, unauthenticated = -13020, unauthorized = -13021, retryLimitExceeded = -13030, cancelled = -13040 }
private func missing(_ path: String) -> NSError { NSError(domain: StorageErrorDomain, code: -13010, userInfo: [NSLocalizedDescriptionKey: "Object \(path) does not exist."]) }
public final class StorageMetadata: NSObject, @unchecked Sendable {
    public var contentType: String?, cacheControl: String?, customMetadata: [String: String]?, contentDisposition: String?, contentEncoding: String?
    public internal(set) var path: String?, size: Int64 = 0, timeCreated: Date?, updated: Date?
    public var name: String? { path.map { ($0 as NSString).lastPathComponent } }
}
public enum StorageTaskStatus: Int, Sendable { case unknown, resume, progress, pause, success, failure }
public final class StorageTaskSnapshot: NSObject, @unchecked Sendable {
    public let task: StorageTask, metadata: StorageMetadata?, reference: StorageReference, progress: Progress?, error: Error?, status: StorageTaskStatus
    init(_ t: StorageTask, _ m: StorageMetadata?, _ r: StorageReference, _ e: Error?) { task = t; metadata = m; reference = r; error = e; status = e == nil ? .success : .failure; let p = Progress(totalUnitCount: max(1, m?.size ?? 1)); p.completedUnitCount = p.totalUnitCount; progress = p }
}
/// Done as it is made: what is asked of it after is told so.
open class StorageTask: NSObject, @unchecked Sendable {
    let reference: StorageReference, metadata: StorageMetadata?, error: Error?
    public private(set) lazy var snapshot = StorageTaskSnapshot(self, metadata, reference, error)
    init(_ r: StorageReference, _ m: StorageMetadata?, _ e: Error?) { reference = r; metadata = m; error = e }
    public func resume() {}
    public func pause() {}
    public func cancel() {}
    @discardableResult public func observe(_ status: StorageTaskStatus, handler: @escaping (StorageTaskSnapshot) -> Void) -> String { if status == snapshot.status || (status == .progress && error == nil) { DispatchQueue.main.async { handler(self.snapshot) } }; return UUID().uuidString }
    public func removeAllObservers() {}
    public func removeAllObservers(for status: StorageTaskStatus) {}
    public func removeObserver(withHandle handle: String) {}
}
public final class StorageUploadTask: StorageTask, @unchecked Sendable {}
public final class StorageDownloadTask: StorageTask, @unchecked Sendable {}
public final class StorageListResult: NSObject, @unchecked Sendable { public let prefixes: [StorageReference], items: [StorageReference], pageToken: String? = nil; init(_ p: [StorageReference], _ i: [StorageReference]) { prefixes = p; items = i } }
public final class StorageReference: NSObject, @unchecked Sendable {
    private static let lock = NSLock()
    nonisolated(unsafe) private static var files: [String: (Data, StorageMetadata)] = [:]
    public let fullPath: String
    init(_ path: String) { fullPath = path }
    public var name: String { (fullPath as NSString).lastPathComponent }
    public var bucket: String { "" }
    public var storage: Storage { .storage() }
    public func root() -> StorageReference { StorageReference("") }
    public func parent() -> StorageReference? { fullPath.isEmpty ? nil : StorageReference((fullPath as NSString).deletingLastPathComponent) }
    public func child(_ path: String) -> StorageReference { StorageReference(fullPath.isEmpty ? path : "\(fullPath)/\(path)") }
    private func file() throws -> (Data, StorageMetadata) { guard let f = Self.lock.withLock({ Self.files[fullPath] }) else { throw missing(fullPath) }; return f }
    private func keep(_ data: Data, _ m: StorageMetadata?) -> StorageMetadata { let m = m ?? StorageMetadata(); m.path = fullPath; m.size = Int64(data.count); m.timeCreated = Date(); m.updated = Date(); Self.lock.withLock { Self.files[fullPath] = (data, m) }; return m }
    private func answer<T>(_ done: ((T?, Error?) -> Void)?, _ body: () throws -> T) { let r = Result(catching: body); DispatchQueue.main.async { switch r { case let .success(v): done?(v, nil); case let .failure(e): done?(nil, e) } } }
    @discardableResult public func putData(_ data: Data, metadata: StorageMetadata? = nil, completion: ((StorageMetadata?, Error?) -> Void)? = nil) -> StorageUploadTask { let m = keep(data, metadata); answer(completion) { m }; return StorageUploadTask(self, m, nil) }
    @discardableResult public func putDataAsync(_ data: Data, metadata: StorageMetadata? = nil, onProgress: ((Progress?) -> Void)? = nil) async throws -> StorageMetadata { keep(data, metadata) }
    @discardableResult public func putFile(from url: URL, metadata: StorageMetadata? = nil, completion: ((StorageMetadata?, Error?) -> Void)? = nil) -> StorageUploadTask { let r = Result { keep(try Data(contentsOf: url), metadata) }; answer(completion) { try r.get() }; switch r { case let .success(m): return StorageUploadTask(self, m, nil); case let .failure(e): return StorageUploadTask(self, nil, e) } }
    @discardableResult public func putFileAsync(from url: URL, metadata: StorageMetadata? = nil, onProgress: ((Progress?) -> Void)? = nil) async throws -> StorageMetadata { keep(try Data(contentsOf: url), metadata) }
    @discardableResult public func getData(maxSize: Int64, completion: @escaping (Data?, Error?) -> Void) -> StorageDownloadTask { answer(completion) { try file().0 }; return StorageDownloadTask(self, nil, nil) }
    public func data(maxSize: Int64) async throws -> Data { try file().0 }
    @discardableResult public func write(toFile url: URL, completion: ((URL?, Error?) -> Void)? = nil) -> StorageDownloadTask { answer(completion) { try file().0.write(to: url); return url }; return StorageDownloadTask(self, nil, nil) }
    private func address() throws -> URL { let (d, m) = try file(); return URL(string: "data:\(m.contentType ?? "application/octet-stream");base64,\(d.base64EncodedString())")! }
    public func downloadURL(completion: @escaping (URL?, Error?) -> Void) { answer(completion, address) }
    public func downloadURL() async throws -> URL { try address() }
    public func getMetadata(completion: @escaping (StorageMetadata?, Error?) -> Void) { answer(completion) { try file().1 } }
    public func getMetadata() async throws -> StorageMetadata { try file().1 }
    public func delete(completion: ((Error?) -> Void)?) { answer({ (_: Void?, e) in completion?(e) }) { _ = try file(); Self.lock.withLock { Self.files[fullPath] = nil } } }
    public func delete() async throws { _ = try file(); Self.lock.withLock { Self.files[fullPath] = nil } }
    private func listed() -> StorageListResult {
        let under = fullPath.isEmpty ? "" : fullPath + "/", names = Self.lock.withLock { Array(Self.files.keys) }.filter { $0.hasPrefix(under) }.map { String($0.dropFirst(under.count)) }.sorted()
        return StorageListResult(Set(names.filter { $0.contains("/") }.map { String($0.prefix { $0 != "/" }) }).sorted().map(child), names.filter { !$0.contains("/") }.map(child))
    }
    public func listAll(completion: @escaping (StorageListResult?, Error?) -> Void) { answer(completion, listed) }
    public func listAll() async throws -> StorageListResult { listed() }
}
public final class Storage: NSObject, @unchecked Sendable {
    private static let one = Storage()
    public class func storage() -> Storage { one }
    public class func storage(app: FirebaseApp) -> Storage { one }
    public class func storage(url: String) -> Storage { one }
    public var maxUploadRetryTime = 600.0, maxDownloadRetryTime = 600.0, maxOperationRetryTime = 120.0
    public func reference() -> StorageReference { StorageReference("") }
    public func reference(withPath path: String) -> StorageReference { StorageReference(path) }
    public func reference(forURL url: String) -> StorageReference { StorageReference(URL(string: url)?.path ?? url) }
    public func useEmulator(withHost host: String, port: Int) {}
}
