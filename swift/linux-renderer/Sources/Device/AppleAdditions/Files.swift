// What iOS's Foundation has of files and the process that swift-corelibs-foundation does not (kind C in
// docs/proposals/ios-apple-stubs.md, as ListFormatter).
import Foundation

extension URL {
    private static func directory(_ which: FileManager.SearchPathDirectory) -> URL {
        FileManager.default.urls(for: which, in: .userDomainMask).first ?? FileManager.default.homeDirectoryForCurrentUser
    }
    public static var applicationSupportDirectory: URL { directory(.applicationSupportDirectory) }
    public static var documentsDirectory: URL { directory(.documentDirectory) }
    public static var cachesDirectory: URL { directory(.cachesDirectory) }
    public static var libraryDirectory: URL { directory(.libraryDirectory) }
}

extension FileManager {
    /// No iCloud here: nil, what iOS answers on a device signed in to none.
    public func url(forUbiquityContainerIdentifier identifier: String?) -> URL? { nil }
}

extension NSDictionary {
    /// The size in a file's attributes (NSDictionary's file attributes accessors).
    public func fileSize() -> UInt64 { (object(forKey: FileAttributeKey.size) as? NSNumber ?? object(forKey: FileAttributeKey.size.rawValue) as? NSNumber)?.uint64Value ?? 0 }
}

extension ProcessInfo {
    public var isiOSAppOnMac: Bool { false }
    public var isMacCatalystApp: Bool { false }
}

/// `nsurl as URL`, for the compiler's bridging. Linux's Foundation traps on an NSURL made of an empty string,
/// which iOS bridges to an empty URL (an empty text field checked with `canOpenURL`, say). The app's binary
/// has this one, by the same symbol, and Foundation's is not called; any other URL is bridged as it does.
@_silgen_name("$s20FoundationEssentials3URLV0A0E36_unconditionallyBridgeFromObjectiveCyAcD5NSURLCSgFZ")
public func _motuBridgeURL(_ source: NSURL?) -> URL {
    guard let source else { fatalError("nil NSURL bridged to URL") }
    if source.absoluteString.isEmpty, let empty = URLComponents().url { return empty }
    var url: URL?
    _ = URL._conditionallyBridgeFromObjectiveC(source, result: &url)
    return url!
}
