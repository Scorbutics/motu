// What iOS's Foundation has of the system's services and Linux's has not, for one app in its process:
// nothing here reaches another process, a server or iCloud.
import Foundation

// MARK: - Activities

public let NSUserActivityTypeBrowsingWeb = "NSUserActivityTypeBrowsingWeb"
public typealias NSUserActivityPersistentIdentifier = String

/// What the user is doing, as the app describes it. Kept; handed to no one (no Handoff, no Spotlight).
open class NSUserActivity: NSObject, @unchecked Sendable {
    public let activityType: String
    open var title: String?
    open var userInfo: [AnyHashable: Any]?
    open var requiredUserInfoKeys: Set<String>?
    open var keywords: Set<String> = []
    open var webpageURL: URL?
    open var referrerURL: URL?
    open var expirationDate: Date?
    open var needsSave = false
    open var targetContentIdentifier: String?
    open var persistentIdentifier: NSUserActivityPersistentIdentifier?
    open var isEligibleForHandoff = true
    open var isEligibleForSearch = false
    open var isEligibleForPublicIndexing = false
    open var isEligibleForPrediction = false

    public init(activityType: String) { self.activityType = activityType }
    open func addUserInfoEntries(from other: [AnyHashable: Any]) { userInfo = (userInfo ?? [:]).merging(other) { $1 } }
    open func becomeCurrent() {}
    open func resignCurrent() {}
    open func invalidate() {}
    open class func deleteSavedUserActivities(withPersistentIdentifiers: [NSUserActivityPersistentIdentifier], completionHandler: @escaping () -> Void) { completionHandler() }
    open class func deleteAllSavedUserActivities(completionHandler: @escaping () -> Void) { completionHandler() }

    private static let payload = "NSUserActivity.typedPayload"
    public func setTypedPayload<T: Codable>(_ value: T) throws { addUserInfoEntries(from: [Self.payload: try JSONEncoder().encode(value)]) }
    public func typedPayload<T: Codable>(_ type: T.Type) throws -> T {
        guard let data = userInfo?[Self.payload] as? Data else { throw CocoaError(.coderValueNotFound) }
        return try JSONDecoder().decode(type, from: data)
    }
}

// MARK: - Item providers

public protocol NSItemProviderReading: AnyObject {
    static var readableTypeIdentifiersForItemProvider: [String] { get }
    static func object(withItemProviderData data: Data, typeIdentifier: String) throws -> Self
}

public protocol NSItemProviderWriting: AnyObject {
    static var writableTypeIdentifiersForItemProvider: [String] { get }
    func loadData(withTypeIdentifier typeIdentifier: String, forItemProviderCompletionHandler completionHandler: @escaping @Sendable (Data?, (any Error)?) -> Void) -> Progress?
}

/// Data dragged, dropped or shared, by its type identifiers: held in the app's memory.
open class NSItemProvider: NSObject, @unchecked Sendable {
    public typealias CompletionHandler = @Sendable (Any?, (any Error)?) -> Void
    public typealias LoadHandler = @Sendable (CompletionHandler?, AnyClass?, [AnyHashable: Any]?) -> Void
    public struct ErrorCode: Sendable { public static let domain = "NSItemProviderErrorDomain" }

    private var items: [(type: String, load: (@escaping (Any?, (any Error)?) -> Void) -> Void)] = []
    private var object: AnyObject?
    open var suggestedName: String?
    open var registeredTypeIdentifiers: [String] { items.map(\.type) }

    public override init() {}
    public init(object: any NSItemProviderWriting) {
        super.init()
        self.object = object
        for type in Swift.type(of: object).writableTypeIdentifiersForItemProvider {
            items.append((type, { done in _ = object.loadData(withTypeIdentifier: type) { done($0, $1) } }))
        }
    }
    public init(item: Any?, typeIdentifier: String?) {
        super.init()
        if let typeIdentifier { items.append((typeIdentifier, { $0(item, nil) })) }
    }
    public convenience init?(contentsOf url: URL!) {
        self.init(item: url, typeIdentifier: "public.file-url")
        suggestedName = url.lastPathComponent
    }

    private func missing(_ type: String) -> any Error { NSError(domain: ErrorCode.domain, code: -1000, userInfo: [NSLocalizedDescriptionKey: "Cannot load representation of type \(type)"]) }

    /// The representation in a file: the item itself when it is one, else its bytes in a new one.
    @discardableResult open func loadInPlaceFileRepresentation(forTypeIdentifier typeIdentifier: String, completionHandler: @escaping @Sendable (URL?, Bool, (any Error)?) -> Void) -> Progress {
        loadItem(forTypeIdentifier: typeIdentifier) { item, error in
            if let url = item as? URL { return completionHandler(url, true, nil) }
            guard let data = item as? Data ?? (item as? String).map({ Data($0.utf8) }) else { return completionHandler(nil, false, error) }
            let file = FileManager.default.temporaryDirectory.appendingPathComponent(UUID().uuidString)
            do { try data.write(to: file); completionHandler(file, false, nil) } catch { completionHandler(nil, false, error) }
        }
        return Progress(totalUnitCount: 1)
    }
    open func hasItemConformingToTypeIdentifier(_ typeIdentifier: String) -> Bool { registeredTypeIdentifiers.contains(typeIdentifier) }
    open func loadItem(forTypeIdentifier typeIdentifier: String, options: [AnyHashable: Any]? = nil, completionHandler: (@Sendable (Any?, (any Error)?) -> Void)? = nil) {
        guard let item = items.first(where: { $0.type == typeIdentifier }) else { completionHandler?(nil, missing(typeIdentifier)); return }
        item.load { completionHandler?($0, $1) }
    }
    public func loadItem(forTypeIdentifier typeIdentifier: String, options: [AnyHashable: Any]? = nil) async throws -> Any {
        guard let item = items.first(where: { $0.type == typeIdentifier }) else { throw missing(typeIdentifier) }
        nonisolated(unsafe) var loaded: Any?, failure: (any Error)?
        await withCheckedContinuation { (done: CheckedContinuation<Void, Never>) in item.load { loaded = $0; failure = $1; done.resume() } }
        if let failure { throw failure }
        guard let loaded else { throw missing(typeIdentifier) }
        return loaded
    }

    open func registerDataRepresentation(forTypeIdentifier typeIdentifier: String, visibility: Int = 0, loadHandler: @escaping @Sendable (@escaping @Sendable (Data?, (any Error)?) -> Void) -> Progress?) {
        items.append((typeIdentifier, { done in nonisolated(unsafe) let done = done; _ = loadHandler { done($0, $1) } }))
    }
    @discardableResult
    open func loadDataRepresentation(forTypeIdentifier typeIdentifier: String, completionHandler: @escaping @Sendable (Data?, (any Error)?) -> Void) -> Progress {
        guard let item = items.first(where: { $0.type == typeIdentifier }) else { completionHandler(nil, missing(typeIdentifier)); return Progress(totalUnitCount: 1) }
        item.load { completionHandler($0 as? Data, $1) }
        return Progress(totalUnitCount: 1)
    }

    open func canLoadObject(ofClass type: any NSItemProviderReading.Type) -> Bool {
        if let object, Swift.type(of: object) == type { return true }
        return type.readableTypeIdentifiersForItemProvider.contains { registeredTypeIdentifiers.contains($0) }
    }
    @discardableResult
    open func loadObject(ofClass type: any NSItemProviderReading.Type, completionHandler: @escaping @Sendable ((any NSItemProviderReading)?, (any Error)?) -> Void) -> Progress {
        let progress = Progress(totalUnitCount: 1)
        if let object = object as? any NSItemProviderReading, Swift.type(of: object) == type { completionHandler(object, nil); return progress }
        guard let id = type.readableTypeIdentifiersForItemProvider.first(where: { registeredTypeIdentifiers.contains($0) }) else { completionHandler(nil, missing("\(type)")); return progress }
        return loadDataRepresentation(forTypeIdentifier: id) { data, error in
            guard let data else { completionHandler(nil, error); return }
            do { completionHandler(try type.object(withItemProviderData: data, typeIdentifier: id), nil) } catch { completionHandler(nil, error) }
        }
    }
}

// MARK: - Undo

/// Undo and redo as Foundation documents them: what is registered while undoing is a redo.
open class UndoManager: NSObject {
    private var undos: [[() -> Void]] = [], redos: [[() -> Void]] = [], open: [[() -> Void]] = []
    public private(set) var isUndoing = false
    public private(set) var isRedoing = false
    open var levelsOfUndo = 0
    open var groupsByEvent = true
    open var undoActionName = ""
    open var redoActionName = ""
    open private(set) var isUndoRegistrationEnabled = true
    open var canUndo: Bool { !undos.isEmpty }
    open var canRedo: Bool { !redos.isEmpty }
    open var groupingLevel: Int { open.count }

    public func registerUndo<Target: AnyObject>(withTarget target: Target, handler: @escaping (Target) -> Void) {
        guard isUndoRegistrationEnabled else { return }
        let step = { [weak target] in if let target { handler(target) } }
        if !open.isEmpty { open[open.count - 1].append(step) } else { push([step]) }
    }
    /// A method is not found by its name here: undoing this does nothing.
    public func registerUndo(withTarget target: Any, selector: Selector, object anObject: Any?) { if let target = target as? AnyObject { registerUndo(withTarget: target) { (_: AnyObject) in } } }
    private func push(_ group: [() -> Void]) {
        guard !group.isEmpty else { return }
        if isUndoing { redos.append(group); return }
        undos.append(group)
        if levelsOfUndo > 0, undos.count > levelsOfUndo { undos.removeFirst() }
        if !isRedoing { redos.removeAll() }
    }
    open func beginUndoGrouping() { open.append([]) }
    open func endUndoGrouping() { guard let group = open.popLast() else { return }; if open.isEmpty { push(group) } else { open[open.count - 1] += group } }
    open func undo() { while !open.isEmpty { endUndoGrouping() }; guard let g = undos.popLast() else { return }; isUndoing = true; beginUndoGrouping(); g.reversed().forEach { $0() }; endUndoGrouping(); isUndoing = false }
    open func redo() { guard let g = redos.popLast() else { return }; isRedoing = true; beginUndoGrouping(); g.reversed().forEach { $0() }; endUndoGrouping(); isRedoing = false }
    open func setActionName(_ name: String) { undoActionName = name }
    open func disableUndoRegistration() { isUndoRegistrationEnabled = false }
    open func enableUndoRegistration() { isUndoRegistrationEnabled = true }
    open func removeAllActions() { undos = []; redos = []; open = [] }
    open func removeAllActions(withTarget target: Any) {}
}

// MARK: - Stores and folders

/// iCloud's key-value store, signed out: values live in the process and never arrive from elsewhere.
open class NSUbiquitousKeyValueStore: NSObject, @unchecked Sendable {
    public static let didChangeExternallyNotification = Notification.Name("NSUbiquitousKeyValueStoreDidChangeExternallyNotification")
    nonisolated(unsafe) private static let shared = NSUbiquitousKeyValueStore()
    open class var `default`: NSUbiquitousKeyValueStore { shared }
    private var values: [String: Any] = [:]
    open var dictionaryRepresentation: [String: Any] { values }
    open func object(forKey key: String) -> Any? { values[key] }
    open func set(_ value: Any?, forKey key: String) { values[key] = value }
    open func removeObject(forKey key: String) { values[key] = nil }
    open func string(forKey key: String) -> String? { values[key] as? String }
    open func array(forKey key: String) -> [Any]? { values[key] as? [Any] }
    open func dictionary(forKey key: String) -> [String: Any]? { values[key] as? [String: Any] }
    open func data(forKey key: String) -> Data? { values[key] as? Data }
    open func longLong(forKey key: String) -> Int64 { (values[key] as? Int64) ?? (values[key] as? Int).map(Int64.init) ?? 0 }
    open func double(forKey key: String) -> Double { values[key] as? Double ?? 0 }
    open func bool(forKey key: String) -> Bool { values[key] as? Bool ?? false }
    @discardableResult open func synchronize() -> Bool { true }
}
public let NSUbiquitousKeyValueStoreChangeReasonKey = "NSUbiquitousKeyValueStoreChangeReasonKey"
public let NSUbiquitousKeyValueStoreChangedKeysKey = "NSUbiquitousKeyValueStoreChangedKeysKey"

extension FileManager {
    /// An app group's folder: one per group, in the temporary folder.
    public func containerURL(forSecurityApplicationGroupIdentifier group: String) -> URL? {
        let url = temporaryDirectory.appendingPathComponent("AppGroup").appendingPathComponent(group, isDirectory: true)
        try? createDirectory(at: url, withIntermediateDirectories: true)
        return url
    }
    /// iCloud is signed out.
    public func url(forUbiquityContainerIdentifier id: String?) -> URL? { nil }
    public var ubiquityIdentityToken: (any NSCoding & NSCopying & NSObjectProtocol)? { nil }
}

extension URL {
    /// Every file is the app's own here.
    public func startAccessingSecurityScopedResource() -> Bool { true }
    public func stopAccessingSecurityScopedResource() {}

    /// As `URL.FormatStyle` writes it by default: the scheme, the host, a port that is not HTTP's own, the path.
    public func formatted() -> String {
        guard var parts = URLComponents(url: self, resolvingAgainstBaseURL: true) else { return absoluteString }
        (parts.user, parts.password, parts.query, parts.fragment) = (nil, nil, nil, nil)
        if ["http": 80, "https": 443][parts.scheme?.lowercased() ?? ""] == parts.port { parts.port = nil }
        return parts.string ?? absoluteString
    }
}

extension UserDefaults {
    public func setValue(_ value: Any?, forKey key: String) { set(value, forKey: key) }
    public func value(forKey key: String) -> Any? { object(forKey: key) }
}

extension ProcessInfo {
    public enum ThermalState: Int, Sendable { case nominal, fair, serious, critical }
    public class var thermalStateDidChangeNotification: Notification.Name { Notification.Name("NSProcessInfoThermalStateDidChangeNotification") }
    public var thermalState: ThermalState { .nominal }
    public var isLowPowerModeEnabled: Bool { false }
}
extension Notification.Name {
    public static let NSProcessInfoPowerStateDidChange = Notification.Name("NSProcessInfoPowerStateDidChangeNotification")
}

// MARK: - Selectors

/// A method's name. LINUX HAS NO OBJECTIVE-C RUNTIME: nothing can be called by one. An app compiles
/// (`#selector(f)` is written `Selector("f")`, objc-free.mjs), but a target-action or a selector observer
/// never fires.
public struct Selector: Hashable, Sendable, ExpressibleByStringLiteral, CustomStringConvertible {
    public let description: String
    public init(_ name: String) { description = name }
    public init(stringLiteral value: String) { self.init(value) }
}
public func NSSelectorFromString(_ name: String) -> Selector { Selector(name) }
public func NSStringFromSelector(_ selector: Selector) -> String { selector.description }

extension NSObject {
    public func responds(to selector: Selector!) -> Bool { false }
    @discardableResult public func perform(_ selector: Selector!) -> Unmanaged<AnyObject>! { nil }
    @discardableResult public func perform(_ selector: Selector!, with object: Any!) -> Unmanaged<AnyObject>! { nil }
    public func perform(_ selector: Selector, with argument: Any?, afterDelay delay: TimeInterval) {}
    public class func cancelPreviousPerformRequests(withTarget target: Any) {}
}
extension NotificationCenter {
    public func addObserver(_ observer: Any, selector: Selector, name: Notification.Name?, object: Any?) {}
}
extension Timer {
    @discardableResult
    public class func scheduledTimer(timeInterval: TimeInterval, target: Any, selector: Selector, userInfo: Any?, repeats: Bool) -> Timer { Timer(timeInterval: timeInterval, repeats: repeats) { _ in } }
    public convenience init(timeInterval: TimeInterval, target: Any, selector: Selector, userInfo: Any?, repeats: Bool) { self.init(timeInterval: timeInterval, repeats: repeats) { _ in } }
}

// MARK: - Core Foundation's names
// Foundation's classes, so that `string as CFString` and back is written as on iOS (Linux's own CFString is
// another type, with no such cast). Where the two are both seen, a file imports these by name
// (`import typealias AppleAdditions.CFString`): oracle/apps/sources.mjs and the generated stubs do.

public typealias CFIndex = Int
public typealias CFTypeRef = AnyObject
public typealias CFString = NSString
public typealias CFAttributedString = NSAttributedString
public typealias CFDictionary = NSDictionary
public typealias CFMutableDictionary = NSMutableDictionary
public typealias CFArray = NSArray
public typealias CFMutableArray = NSMutableArray
public typealias CFData = NSData
public typealias CFMutableData = NSMutableData
public typealias CFUUID = NSUUID
public typealias CFURL = NSURL
public typealias CFNumber = NSNumber
public typealias CFBoolean = NSNumber
public typealias CFError = NSError
public typealias CFDate = NSDate
public typealias CFTimeInterval = Double
public typealias CFPropertyList = AnyObject
nonisolated(unsafe) public let kCFBundleVersionKey: CFString! = "CFBundleVersion", kCFBundleNameKey: CFString! = "CFBundleName", kCFBundleIdentifierKey: CFString! = "CFBundleIdentifier", kCFBundleExecutableKey: CFString! = "CFBundleExecutable"
nonisolated(unsafe) public let kCFBooleanTrue: CFBoolean! = NSNumber(value: true), kCFBooleanFalse: CFBoolean! = NSNumber(value: false)
public typealias OSStatus = Int32
/// Where a method leaves its error (`&error`).
public typealias NSErrorPointer = UnsafeMutablePointer<NSError?>?
public typealias OSType = UInt32
public typealias FourCharCode = UInt32

// MARK: - Values

/// A rectangle, point or size in an NSValue (a keyboard's frame in its notification), by the names
/// iOS gives them.
extension NSValue {
    public convenience init(cgRect: CGRect) { self.init(rect: cgRect) }
    public convenience init(cgPoint: CGPoint) { self.init(point: cgPoint) }
    public convenience init(cgSize: CGSize) { self.init(size: cgSize) }
    public var cgRectValue: CGRect { rectValue }
    public var cgPointValue: CGPoint { pointValue }
    public var cgSizeValue: CGSize { sizeValue }
}

// MARK: - Extensions

/// What a host app hands an app extension: nothing here, where no app hosts another.
open class NSExtensionItem: NSObject {
    open var attributedTitle: NSAttributedString?
    open var attributedContentText: NSAttributedString?
    open var attachments: [NSItemProvider]?
    open var userInfo: [AnyHashable: Any]?
}
open class NSExtensionContext: NSObject {
    open var inputItems: [Any] { [] }
    open func completeRequest(returningItems items: [Any]?, completionHandler: (@Sendable (Bool) -> Void)? = nil) { completionHandler?(false) }
    open func cancelRequest(withError error: any Error) {}
    open func open(_ url: URL, completionHandler: (@Sendable (Bool) -> Void)? = nil) { completionHandler?(false) }
}
