import Foundation

/// The phone's settings a frame is drawn under, when a request asks for others than the device's own:
/// the ENVIRONMENT MATRIX (oracle/environments.json). A mount's seed carries them as `_environment`,
/// so every answer is keyed by them as by the rest of its seed, and each renderer puts them where its
/// platform does (the iOS renderer as the device's traits, the Linux one in the engine's environment).
///
///     "_environment": {"colorScheme": "dark", "dynamicTypeSize": "accessibility3",
///                      "layoutDirection": "rightToLeft", "locale": "fr_FR"}
///
/// Each is optional; what is absent is the device's own. An island never sees the key.
public struct Settings: Equatable {
    public static let key = "_environment"

    /// "light" or "dark".
    public var colorScheme: String?
    /// One of SwiftUI's `DynamicTypeSize` case names: "xSmall" … "xxxLarge", "accessibility1" … "accessibility5".
    public var dynamicTypeSize: String?
    /// "leftToRight" or "rightToLeft".
    public var layoutDirection: String?
    /// A locale identifier, as "fr_FR".
    public var locale: String?

    public init(colorScheme: String? = nil, dynamicTypeSize: String? = nil, layoutDirection: String? = nil, locale: String? = nil) {
        self.colorScheme = colorScheme
        self.dynamicTypeSize = dynamicTypeSize
        self.layoutDirection = layoutDirection
        self.locale = locale
    }

    public static let sizes = ["xSmall", "small", "medium", "large", "xLarge", "xxLarge", "xxxLarge",
                               "accessibility1", "accessibility2", "accessibility3", "accessibility4", "accessibility5"]

    /// The settings a seed asks for (none: nil), and the seed without them. A value not understood is
    /// refused: a frame drawn under the wrong settings would be compared as if it were right.
    public static func take(from seed: [String: Any]) throws -> (settings: Settings?, seed: [String: Any]) {
        guard let raw = seed[key] else { return (nil, seed) }
        var rest = seed
        rest[key] = nil
        guard let values = raw as? [String: Any] else { throw SettingsError("\(key) is an object of settings") }
        var s = Settings()
        for (name, value) in values {
            guard let v = value as? String else { throw SettingsError("\(key).\(name) is a string") }
            switch name {
            case "colorScheme":
                guard ["light", "dark"].contains(v) else { throw SettingsError("colorScheme is light or dark, not \(v)") }
                s.colorScheme = v
            case "dynamicTypeSize":
                guard sizes.contains(v) else { throw SettingsError("dynamicTypeSize is one of \(sizes.joined(separator: ", ")), not \(v)") }
                s.dynamicTypeSize = v
            case "layoutDirection":
                guard ["leftToRight", "rightToLeft"].contains(v) else { throw SettingsError("layoutDirection is leftToRight or rightToLeft, not \(v)") }
                s.layoutDirection = v
            case "locale":
                s.locale = v
            default:
                throw SettingsError("\(key) has no setting '\(name)' (colorScheme, dynamicTypeSize, layoutDirection, locale)")
            }
        }
        return (s, rest)
    }

    /// UIKit's content size category for `dynamicTypeSize` (UIContentSizeCategory's raw value).
    public var contentSizeCategory: String? {
        guard let size = dynamicTypeSize else { return nil }
        let names = ["xSmall": "XS", "small": "S", "medium": "M", "large": "L", "xLarge": "XL", "xxLarge": "XXL", "xxxLarge": "XXXL",
                     "accessibility1": "AccessibilityM", "accessibility2": "AccessibilityL", "accessibility3": "AccessibilityXL",
                     "accessibility4": "AccessibilityXXL", "accessibility5": "AccessibilityXXXL"]
        return names[size].map { "UICTContentSizeCategory\($0)" }
    }
}

public struct SettingsError: Error, CustomStringConvertible {
    public let description: String
    public init(_ description: String) { self.description = description }
}
