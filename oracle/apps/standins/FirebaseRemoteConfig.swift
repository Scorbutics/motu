// Firebase Remote Config by its public documentation (FirebaseCore.swift says why): the app's own defaults, and nothing fetched.
@_exported import FirebaseCore
import Foundation

public enum RemoteConfigFetchStatus: Int, Sendable { case noFetchYet, success, failure, throttled }
public enum RemoteConfigFetchAndActivateStatus: Int, Sendable { case successFetchedFromRemote, successUsingPreFetchedData, error }
public enum RemoteConfigSource: Int, Sendable { case remote, `default`, `static` }
private let offline = NSError(domain: "com.google.remoteconfig.ErrorDomain", code: 8003, userInfo: [NSLocalizedDescriptionKey: "The network is not available."])
public final class RemoteConfigValue: NSObject, @unchecked Sendable {
    let value: Any?; init(_ v: Any?) { value = v }
    public var source: RemoteConfigSource { value == nil ? .static : .default }
    public var stringValue: String { value.map { "\($0)" } ?? "" }
    public var numberValue: NSNumber { value as? NSNumber ?? NSNumber(value: Double(stringValue) ?? 0) }
    public var boolValue: Bool { value as? Bool ?? ["true", "1", "yes", "y", "on"].contains(stringValue.lowercased()) }
    public var dataValue: Data { value as? Data ?? Data(stringValue.utf8) }
    public var jsonValue: Any? { try? JSONSerialization.jsonObject(with: dataValue) }
}
public final class RemoteConfigSettings: NSObject, @unchecked Sendable { public var minimumFetchInterval = 43200.0, fetchTimeout = 60.0 }
public final class RemoteConfig: NSObject, @unchecked Sendable {
    private static let one = RemoteConfig()
    public class func remoteConfig() -> RemoteConfig { one }
    public var configSettings = RemoteConfigSettings(), lastFetchTime: Date?, lastFetchStatus = RemoteConfigFetchStatus.noFetchYet
    private var defaults: [String: Any] = [:]
    public func setDefaults(_ d: [String: NSObject]?) { defaults = d ?? [:] }
    public func setDefaults(fromPlist name: String?) { defaults = Bundle.main.path(forResource: name, ofType: "plist").flatMap(NSDictionary.init(contentsOfFile:)) as? [String: Any] ?? [:] }
    public func configValue(forKey key: String?) -> RemoteConfigValue { RemoteConfigValue(key.flatMap { defaults[$0] }) }
    public subscript(key: String) -> RemoteConfigValue { configValue(forKey: key) }
    public func fetch(completionHandler: ((RemoteConfigFetchStatus, Error?) -> Void)? = nil) { DispatchQueue.main.async { completionHandler?(.failure, offline) } }
    public func fetch(withExpirationDuration: TimeInterval, completionHandler: ((RemoteConfigFetchStatus, Error?) -> Void)? = nil) { fetch(completionHandler: completionHandler) }
    public func fetchAndActivate(completionHandler: ((RemoteConfigFetchAndActivateStatus, Error?) -> Void)? = nil) { DispatchQueue.main.async { completionHandler?(.error, offline) } }
    @discardableResult public func fetchAndActivate() async throws -> RemoteConfigFetchAndActivateStatus { throw offline }
    public func activate(completion: ((Bool, Error?) -> Void)? = nil) { DispatchQueue.main.async { completion?(false, nil) } }
    @discardableResult public func activate() async throws -> Bool { false }
}
