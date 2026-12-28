// Foundation's own types that Linux's lacks, written from their documentation: file wrappers, weak collections and
// value transformers. They do what they say, in memory and on the disk.
public import Foundation
#if canImport(FoundationNetworking)
public import FoundationNetworking
#endif

public typealias AutoreleasingUnsafeMutablePointer<Pointee> = UnsafeMutablePointer<Pointee>
public typealias CFOptionFlags = UInt
public let NSURLSessionDownloadTaskResumeData = "NSURLSessionDownloadTaskResumeData"
public let NSURLAuthenticationMethodClientCertificate = "NSURLAuthenticationMethodClientCertificate"

extension Notification.Name {
    public static let NSUndoManagerCheckpoint = Notification.Name("NSUndoManagerCheckpointNotification")
    public static let NSUndoManagerDidUndoChange = Notification.Name("NSUndoManagerDidUndoChangeNotification")
    public static let NSUndoManagerDidRedoChange = Notification.Name("NSUndoManagerDidRedoChangeNotification")
    public static let NSUndoManagerDidCloseUndoGroup = Notification.Name("NSUndoManagerDidCloseUndoGroupNotification")
}

// MARK: - FileWrapper

/// A file, a folder of them or a link, held in memory until it is written.
open class FileWrapper: NSObject, @unchecked Sendable {
    public struct ReadingOptions: OptionSet, Sendable {
        public let rawValue: UInt
        public init(rawValue: UInt) { self.rawValue = rawValue }
        public static let immediate = ReadingOptions(rawValue: 1)
        public static let withoutMapping = ReadingOptions(rawValue: 2)
    }
    public struct WritingOptions: OptionSet, Sendable {
        public let rawValue: UInt
        public init(rawValue: UInt) { self.rawValue = rawValue }
        public static let atomic = WritingOptions(rawValue: 1)
        public static let withNameUpdating = WritingOptions(rawValue: 2)
    }
    private enum Contents { case file(Data), folder([String: FileWrapper]), link(URL) }
    private var contents: Contents

    open var preferredFilename: String?
    open var filename: String?
    open var fileAttributes: [String: Any] = [:]

    public init(regularFileWithContents contents: Data) { self.contents = .file(contents) }
    public init(directoryWithFileWrappers childrenByPreferredName: [String: FileWrapper]) {
        contents = .folder(childrenByPreferredName)
        for (name, child) in childrenByPreferredName where child.preferredFilename == nil { child.preferredFilename = name }
    }
    public init(symbolicLinkWithDestinationURL url: URL) { contents = .link(url) }
    public init(url: URL, options: ReadingOptions = []) throws {
        contents = try Self.read(url)
        super.init()
        filename = url.lastPathComponent
        preferredFilename = url.lastPathComponent
    }
    private static func read(_ url: URL) throws -> Contents {
        let files = FileManager.default
        if let to = try? files.destinationOfSymbolicLink(atPath: url.path) { return .link(URL(fileURLWithPath: to, relativeTo: url.deletingLastPathComponent())) }
        guard try files.attributesOfItem(atPath: url.path)[.type] as? FileAttributeType == .typeDirectory else { return .file(try Data(contentsOf: url)) }
        var children: [String: FileWrapper] = [:]
        for name in try files.contentsOfDirectory(atPath: url.path) { children[name] = try FileWrapper(url: url.appendingPathComponent(name)) }
        return .folder(children)
    }

    open var isDirectory: Bool { if case .folder = contents { true } else { false } }
    open var isRegularFile: Bool { if case .file = contents { true } else { false } }
    open var isSymbolicLink: Bool { if case .link = contents { true } else { false } }
    open var regularFileContents: Data? { if case let .file(data) = contents { data } else { nil } }
    open var fileWrappers: [String: FileWrapper]? { if case let .folder(children) = contents { children } else { nil } }
    open var symbolicLinkDestinationURL: URL? { if case let .link(url) = contents { url } else { nil } }

    /// Under its preferred name, or that with a number when another has it.
    @discardableResult open func addFileWrapper(_ child: FileWrapper) -> String {
        guard case var .folder(children) = contents, let name = child.preferredFilename else { return "" }
        var key = name, n = 1
        while children[key] != nil, children[key] !== child { n += 1; key = "\(n)__#$!@%!#__\(name)" }
        children[key] = child
        contents = .folder(children)
        return key
    }
    @discardableResult open func addRegularFile(withContents data: Data, preferredFilename fileName: String) -> String {
        let child = FileWrapper(regularFileWithContents: data)
        child.preferredFilename = fileName
        return addFileWrapper(child)
    }
    open func removeFileWrapper(_ child: FileWrapper) {
        guard case let .folder(children) = contents else { return }
        contents = .folder(children.filter { $0.value !== child })
    }
    open func keyForChildFileWrapper(_ child: FileWrapper) -> String? { fileWrappers?.first { $0.value === child }?.key }
    open func matchesContents(of url: URL) -> Bool { regularFileContents.map { $0 == (try? Data(contentsOf: url)) } ?? true }
    open func read(from url: URL, options: ReadingOptions = []) throws { contents = try Self.read(url) }

    open func write(to url: URL, options: WritingOptions = [], originalContentsURL: URL?) throws {
        switch contents {
        case let .file(data): try data.write(to: url, options: options.contains(.atomic) ? .atomic : [])
        case let .link(to): try FileManager.default.createSymbolicLink(at: url, withDestinationURL: to)
        case let .folder(children):
            try FileManager.default.createDirectory(at: url, withIntermediateDirectories: true)
            for (name, child) in children { try child.write(to: url.appendingPathComponent(name), options: options, originalContentsURL: nil) }
        }
        if options.contains(.withNameUpdating) { filename = url.lastPathComponent }
    }
}

// MARK: - Weak collections

public struct NSPointerFunctions: Sendable {
    public struct Options: OptionSet, Sendable {
        public let rawValue: UInt
        public init(rawValue: UInt) { self.rawValue = rawValue }
        public static let strongMemory: Options = []
        public static let weakMemory = Options(rawValue: 5)
        public static let objectPersonality: Options = []
        public static let objectPointerPersonality = Options(rawValue: 512)
        public static let copyIn = Options(rawValue: 65536)
    }
}

private struct Held {
    weak var weakly: AnyObject?
    var strongly: AnyObject?
    init(_ object: AnyObject, weak: Bool) { if weak { weakly = object } else { strongly = object } }
    var object: AnyObject? { strongly ?? weakly }
}
private func isSame(_ a: AnyObject, _ b: AnyObject, _ options: NSPointerFunctions.Options) -> Bool {
    if a === b { return true }
    guard !options.contains(.objectPointerPersonality), let a = a as? NSObject, let b = b as? NSObject else { return false }
    return a.isEqual(b)
}

/// A set that may hold its members weakly.
open class NSHashTable<ObjectType: AnyObject>: NSObject {
    private let options: NSPointerFunctions.Options
    private var held: [Held] = []
    public init(options: NSPointerFunctions.Options = [], capacity initialCapacity: Int = 0) { self.options = options }
    public convenience override init() { self.init(options: []) }
    open class func weakObjects() -> NSHashTable<ObjectType> { NSHashTable(options: .weakMemory) }

    open var allObjects: [ObjectType] { held.compactMap { $0.object as? ObjectType } }
    open var count: Int { allObjects.count }
    open var anyObject: ObjectType? { allObjects.first }
    open func contains(_ anObject: ObjectType?) -> Bool { member(anObject) != nil }
    open func member(_ object: ObjectType?) -> ObjectType? { object.flatMap { object in allObjects.first { isSame($0, object, options) } } }
    open func add(_ object: ObjectType?) {
        guard let object, !contains(object) else { return }
        held.removeAll { $0.object == nil }
        held.append(Held(object, weak: options.contains(.weakMemory)))
    }
    open func remove(_ object: ObjectType?) {
        guard let object else { return }
        held.removeAll { $0.object.map { isSame($0, object, options) } ?? true }
    }
    open func removeAllObjects() { held = [] }
    open func objectEnumerator() -> NSEnumerator { NSArray(array: allObjects).objectEnumerator() }
}

/// A dictionary that may hold its keys or its values weakly.
open class NSMapTable<KeyType: AnyObject, ObjectType: AnyObject>: NSObject {
    private let keyOptions, valueOptions: NSPointerFunctions.Options
    private var held: [(key: Held, value: Held)] = []
    public init(keyOptions: NSPointerFunctions.Options = [], valueOptions: NSPointerFunctions.Options = [], capacity initialCapacity: Int = 0) {
        (self.keyOptions, self.valueOptions) = (keyOptions, valueOptions)
    }
    public convenience override init() { self.init(keyOptions: []) }
    open class func strongToStrongObjects() -> NSMapTable<KeyType, ObjectType> { NSMapTable() }
    open class func weakToStrongObjects() -> NSMapTable<KeyType, ObjectType> { NSMapTable(keyOptions: .weakMemory) }
    open class func strongToWeakObjects() -> NSMapTable<KeyType, ObjectType> { NSMapTable(valueOptions: .weakMemory) }
    open class func weakToWeakObjects() -> NSMapTable<KeyType, ObjectType> { NSMapTable(keyOptions: .weakMemory, valueOptions: .weakMemory) }

    private func drop() { held.removeAll { $0.key.object == nil || $0.value.object == nil } }
    open var count: Int { drop(); return held.count }
    open func object(forKey aKey: KeyType?) -> ObjectType? {
        guard let aKey else { return nil }
        return held.first { $0.key.object.map { isSame($0, aKey, keyOptions) } ?? false }?.value.object as? ObjectType
    }
    open func removeObject(forKey aKey: KeyType?) {
        guard let aKey else { return }
        held.removeAll { $0.key.object.map { isSame($0, aKey, keyOptions) } ?? true }
    }
    open func setObject(_ anObject: ObjectType?, forKey aKey: KeyType?) {
        removeObject(forKey: aKey)
        guard let anObject, let aKey else { return }
        held.append((Held(aKey, weak: keyOptions.contains(.weakMemory)), Held(anObject, weak: valueOptions.contains(.weakMemory))))
    }
    open func removeAllObjects() { held = [] }
    open func keyEnumerator() -> NSEnumerator { NSArray(array: held.compactMap(\.key.object)).objectEnumerator() }
    open func objectEnumerator() -> NSEnumerator? { NSArray(array: held.compactMap(\.value.object)).objectEnumerator() }
}

// MARK: - Value transformers

public struct NSValueTransformerName: RawRepresentable, Hashable, Sendable {
    public let rawValue: String
    public init(_ rawValue: String) { self.rawValue = rawValue }
    public init(rawValue: String) { self.rawValue = rawValue }
    public static let negateBooleanTransformerName = NSValueTransformerName("NSNegateBoolean")
    public static let isNilTransformerName = NSValueTransformerName("NSIsNil")
    public static let isNotNilTransformerName = NSValueTransformerName("NSIsNotNil")
    public static let secureUnarchiveFromDataTransformerName = NSValueTransformerName("NSSecureUnarchiveFromData")
}

/// Turns one value into another, and may turn it back; found by name.
open class ValueTransformer: NSObject, @unchecked Sendable {
    nonisolated(unsafe) private static var named: [NSValueTransformerName: ValueTransformer] = [:]
    private static let lock = NSLock()

    public override init() {}
    open class func setValueTransformer(_ transformer: ValueTransformer?, forName name: NSValueTransformerName) { lock.withLock { named[name] = transformer } }
    public convenience init?(forName name: NSValueTransformerName) { return nil }
    open class func valueTransformerNames() -> [NSValueTransformerName] { lock.withLock { Array(named.keys) } }
    open class func transformedValueClass() -> AnyClass { NSObject.self }
    open class func allowsReverseTransformation() -> Bool { false }
    open func transformedValue(_ value: Any?) -> Any? { nil }
    open func reverseTransformedValue(_ value: Any?) -> Any? { transformedValue(value) }
}

/// An archive's data into the object it holds.
open class NSSecureUnarchiveFromDataTransformer: ValueTransformer, @unchecked Sendable {
    open class var allowedTopLevelClasses: [AnyClass] { [NSArray.self, NSDictionary.self, NSSet.self, NSString.self, NSNumber.self, NSDate.self, NSData.self, NSURL.self, NSUUID.self, NSNull.self] }
    open override class func allowsReverseTransformation() -> Bool { true }
    open override func transformedValue(_ value: Any?) -> Any? {
        guard let data = value as? Data else { return nil }
        return try? NSKeyedUnarchiver.unarchivedObject(ofClasses: Self.allowedTopLevelClasses, from: data)
    }
    open override func reverseTransformedValue(_ value: Any?) -> Any? {
        value.flatMap { try? NSKeyedArchiver.archivedData(withRootObject: $0, requiringSecureCoding: true) }
    }
}

extension URL {
    /// Whether a file, wherever it is kept, can be read: here it is on this disk or it is not.
    public func checkPromisedItemIsReachable() throws -> Bool { try checkResourceIsReachable() }
}

extension Stream {
    #if !os(WASI)
    /// Two streams, what is written to the one read from the other: a pipe's ends.
    public class func getBoundStreams(withBufferSize bufferSize: Int, inputStream: inout InputStream?, outputStream: inout OutputStream?) {
        var ends: [Int32] = [0, 0]
        guard pipe(&ends) == 0 else { return }
        // Each stream opens the end anew when it is opened, by its name; until then this process holds both, and
        // for good: the reader sees all that is written, but not that the writer was closed.
        inputStream = InputStream(fileAtPath: "/dev/fd/\(ends[0])")
        outputStream = OutputStream(toFileAtPath: "/dev/fd/\(ends[1])", append: true)
    }
    #endif
}

extension Timer {
    /// `Timer()`: Objective-C's empty initializer, which Linux's has none of. A timer in no run loop, which never fires:
    /// what holds a variable's place until a real one is scheduled.
    public convenience init(_ nothing: Void = ()) { self.init(timeInterval: .greatestFiniteMagnitude, repeats: false) { _ in } }
}

#if canImport(FoundationNetworking)
extension URLCache {
    /// Kept in a folder given by its URL, or in the app's own.
    public convenience init(memoryCapacity: Int, diskCapacity: Int, directory: URL? = nil) {
        self.init(memoryCapacity: memoryCapacity, diskCapacity: diskCapacity, diskPath: directory?.path)
    }
}
#endif

extension NSCalendar {
    /// The calendar unit a date is in, answered through pointers as Objective-C does.
    public func range(of unit: NSCalendar.Unit, start: UnsafeMutablePointer<NSDate?>?, interval: UnsafeMutablePointer<TimeInterval>?, for date: Date) -> Bool {
        guard let range: DateInterval = self.range(of: unit, for: date) else { return false }
        start?.pointee = range.start as NSDate
        interval?.pointee = range.duration
        return true
    }
}
