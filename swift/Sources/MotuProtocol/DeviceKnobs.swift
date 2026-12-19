import Foundation

/// The DEVICE a frame is drawn on, when a request sets what the app's services answer
/// (docs/proposals/ios-apple-stubs.md, Control): the KNOBS. A mount's seed carries them as `_device`, so
/// every answer is keyed by them as by the rest of its seed; an island never sees the key.
///
///     "_device": {"permissions": {"location": "granted"}, "location": {"lat": 48.85, "lng": 2.35},
///                 "gameCenter": {"signedIn": true, "player": "Ana"}, "haptics": {"supported": true}}
///
/// The keys Android's DeviceState has keep its names (permissions, location, sensors, network, battery,
/// clipboard, notifications); the iOS-only ones sit beside them. What is absent is the device's own:
/// on Linux the Simulator's out-of-the-box answers, as the oracle measured them.
public enum DeviceKnobs {
    public static let key = "_device"

    public static let shared = ["permissions", "location", "sensors", "network", "battery", "clipboard", "notifications"]
    public static let iOS = ["gameCenter", "haptics", "audioSession", "speech", "storeKit"]

    /// The knobs a seed sets (none: nil), and the seed without them. A knob not known is refused: a frame
    /// drawn on a device set otherwise would be compared as if it were right.
    public static func take(from seed: [String: Any]) throws -> (knobs: [String: Any]?, seed: [String: Any]) {
        guard let raw = seed[key] else { return (nil, seed) }
        var rest = seed
        rest[key] = nil
        guard let knobs = raw as? [String: Any] else { throw SettingsError("\(key) is an object of knobs") }
        for name in knobs.keys where !(shared + iOS).contains(name) {
            throw SettingsError("\(key) has no knob '\(name)' (\((shared + iOS).joined(separator: ", ")))")
        }
        return (knobs, rest)
    }
}
