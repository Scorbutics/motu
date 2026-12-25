// Firebase Crashlytics by its public documentation (FirebaseCore.swift says why): reporting nothing.
@_exported import FirebaseCore
import Foundation

public final class ExceptionModel: NSObject { public init(name: String, reason: String) {} }
public final class Crashlytics: NSObject, @unchecked Sendable {
    private static let one = Crashlytics()
    public class func crashlytics() -> Crashlytics { one }
    public func log(_ message: String) {}
    public func log(format: String, arguments: CVaListPointer) {}
    public func setCustomValue(_ value: Any?, forKey key: String) {}
    public func setCustomKeysAndValues(_ all: [AnyHashable: Any]) {}
    public func setUserID(_ id: String?) {}
    public func record(error: Error) {}
    public func record(error: Error, userInfo: [String: Any]?) {}
    public func record(exceptionModel: ExceptionModel) {}
    public func didCrashDuringPreviousExecution() -> Bool { false }
    public func setCrashlyticsCollectionEnabled(_ on: Bool) {}
    public func isCrashlyticsCollectionEnabled() -> Bool { false }
    public func sendUnsentReports() {}
    public func deleteUnsentReports() {}
}
