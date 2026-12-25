// Firebase's SDK (Apache 2.0) is Objective-C, C++ and binaries, which Linux's apps are not given: its names as its public
// documentation gives them. Nothing leaves the process: no account is signed in, and the databases start empty.
import Foundation

public final class FirebaseOptions: NSObject, @unchecked Sendable {
    public var apiKey: String?, bundleID = "", clientID: String?, trackingID: String?, gcmSenderID: String, projectID: String?, googleAppID: String, databaseURL: String?, storageBucket: String?, appGroupID: String?
    public init(googleAppID: String, gcmSenderID: String) { self.googleAppID = googleAppID; self.gcmSenderID = gcmSenderID }
    public init?(contentsOfFile path: String) {
        guard let p = NSDictionary(contentsOfFile: path) as? [String: Any] else { return nil }
        googleAppID = p["GOOGLE_APP_ID"] as? String ?? ""; gcmSenderID = p["GCM_SENDER_ID"] as? String ?? ""
        super.init()
        apiKey = p["API_KEY"] as? String; clientID = p["CLIENT_ID"] as? String; projectID = p["PROJECT_ID"] as? String; storageBucket = p["STORAGE_BUCKET"] as? String; databaseURL = p["DATABASE_URL"] as? String
    }
    public class func defaultOptions() -> FirebaseOptions? { Bundle.main.path(forResource: "GoogleService-Info", ofType: "plist").flatMap(FirebaseOptions.init(contentsOfFile:)) }
}
public enum FirebaseLoggerLevel: Int, Sendable { case error = 3, warning, notice, info, debug; public static let min = FirebaseLoggerLevel.error, max = FirebaseLoggerLevel.debug }
public final class FirebaseConfiguration: NSObject, @unchecked Sendable {
    public static let shared = FirebaseConfiguration()
    public func setLoggerLevel(_ level: FirebaseLoggerLevel) {}
}
public final class FirebaseApp: NSObject, @unchecked Sendable {
    nonisolated(unsafe) private static var made: [String: FirebaseApp] = [:]
    public let name: String, options: FirebaseOptions
    public var isDataCollectionDefaultEnabled = false
    init(_ name: String, _ options: FirebaseOptions) { self.name = name; self.options = options }
    /// (On iOS it stops an app that has no GoogleService-Info.plist, which an open-source app keeps to itself.)
    public class func configure() { configure(options: FirebaseOptions.defaultOptions() ?? FirebaseOptions(googleAppID: "", gcmSenderID: "")) }
    public class func configure(options: FirebaseOptions) { configure(name: "__FIRAPP_DEFAULT", options: options) }
    public class func configure(name: String, options: FirebaseOptions) { made[name] = FirebaseApp(name, options) }
    public class func app() -> FirebaseApp? { made["__FIRAPP_DEFAULT"] }
    public class func app(name: String) -> FirebaseApp? { made[name] }
    public class var allApps: [String: FirebaseApp]? { made }
    public func delete(_ completion: @escaping (Bool) -> Void) { Self.made[name] = nil; completion(true) }
}
