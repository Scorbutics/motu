// A record's fields, kept in the record: what CloudKit would send. On iOS a value is Objective-C's or Swift's by two
// protocols, and the subscript has a form for each; nothing bridges on Linux, so both are one protocol here, which
// the same types adopt.
import AppleStubs
public import CoreLocation
public import Foundation

public protocol CKRecordValueProtocol {}
public typealias __CKRecordObjCValue = CKRecordValueProtocol
public typealias CKRecordValue = CKRecordValueProtocol

extension String: CKRecordValueProtocol {}
extension Date: CKRecordValueProtocol {}
extension Data: CKRecordValueProtocol {}
extension Bool: CKRecordValueProtocol {}
extension Double: CKRecordValueProtocol {}
extension Float: CKRecordValueProtocol {}
extension Int: CKRecordValueProtocol {}
extension Int8: CKRecordValueProtocol {}
extension Int16: CKRecordValueProtocol {}
extension Int32: CKRecordValueProtocol {}
extension Int64: CKRecordValueProtocol {}
extension UInt: CKRecordValueProtocol {}
extension UInt8: CKRecordValueProtocol {}
extension UInt16: CKRecordValueProtocol {}
extension UInt32: CKRecordValueProtocol {}
extension UInt64: CKRecordValueProtocol {}
extension Array: CKRecordValueProtocol where Element: CKRecordValueProtocol {}
extension NSString: CKRecordValueProtocol {}
extension NSDate: CKRecordValueProtocol {}
extension NSData: CKRecordValueProtocol {}
extension NSNumber: CKRecordValueProtocol {}
extension NSArray: CKRecordValueProtocol {}
extension CKRecord.Reference: CKRecordValueProtocol {}
extension CKAsset: CKRecordValueProtocol {}
extension CLLocation: CKRecordValueProtocol {}

public protocol CKRecordKeyValueSetting: AnyObject {
    func object(forKey key: String) -> (any CKRecordValueProtocol)?
    func setObject(_ object: (any CKRecordValueProtocol)?, forKey key: String)
    subscript(key: String) -> (any CKRecordValueProtocol)? { get set }
    func allKeys() -> [String]
    func changedKeys() -> [String]
}
extension CKRecordKeyValueSetting {
    public subscript<T: CKRecordValueProtocol>(key: String) -> T? {
        get { object(forKey: key) as? T }
        set { setObject(newValue, forKey: key) }
    }
}

extension CKRecord: CKRecordKeyValueSetting {
    private var fields: [String: any CKRecordValueProtocol] {
        get { _stubValues.stored("CKRecord.fields") as? [String: any CKRecordValueProtocol] ?? [:] }
        set { _stubValues.set("CKRecord.fields", newValue) }
    }
    private var changed: Set<String> {
        get { _stubValues.stored("CKRecord.changed") as? Set<String> ?? [] }
        set { _stubValues.set("CKRecord.changed", newValue) }
    }
    public func object(forKey key: String) -> (any CKRecordValueProtocol)? { fields[key] }
    public func setObject(_ object: (any CKRecordValueProtocol)?, forKey key: String) {
        fields[key] = object
        changed.insert(key)
    }
    public subscript(key: String) -> (any CKRecordValueProtocol)? {
        get { object(forKey: key) }
        set { setObject(newValue, forKey: key) }
    }
    public func allKeys() -> [String] { fields.keys.sorted() }
    public func changedKeys() -> [String] { changed.sorted() }
    /// Key-value coding's way to the same fields.
    public func value(forKey key: String) -> Any? { fields[key] }
    public func setValue(_ value: Any?, forKey key: String) { setObject(value as? any CKRecordValueProtocol, forKey: key) }
}
