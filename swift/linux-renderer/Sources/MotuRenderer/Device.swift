import Foundation
@_spi(Headless) import OpenSwiftUI

/// The device the Linux frames are drawn for: the iOS oracle's (an iPhone 16 Pro in the Simulator, as
/// its `display` answer records), so a frame from either can be laid over the other.
///
/// Another device (the iPad of the environment matrix) is MOTU_DEVICE: a profile of oracle/devices.json,
/// each value as the oracle's capture on that device answered it (`display`, `environment.safeArea`).
enum Device {
    /// The profile MOTU_DEVICE names (MOTU_DEVICES: the file, else oracle/devices.json beside the
    /// repo's swift/), or nil for the phone.
    private static let profile: [String: Any]? = {
        guard let name = ProcessInfo.processInfo.environment["MOTU_DEVICE"], !name.isEmpty, name != "iphone" else { return nil }
        let path = ProcessInfo.processInfo.environment["MOTU_DEVICES"]
            ?? URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../../oracle/devices.json").path
        guard let data = FileManager.default.contents(atPath: path),
              let all = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let devices = all["devices"] as? [String: Any], let profile = devices[name] as? [String: Any] else {
            fatalError("MOTU_DEVICE=\(name): no such device in \(path)")
        }
        // Measured, never guessed: a profile the oracle has not answered for yet cannot be drawn.
        for key in ["width", "height", "density", "safeArea", "statusBarHeight", "sizeClass"] where profile[key] == nil {
            fatalError("MOTU_DEVICE=\(name): \(key) is not measured yet (\(path): from the device's capture)")
        }
        return profile
    }()
    private static func value(_ key: String, _ phone: CGFloat) -> CGFloat {
        (profile?[key] as? Double).map { CGFloat($0) } ?? phone
    }
    static let name = (profile?["name"] as? String) ?? "iPhone 16 Pro"
    /// The display a page asked for in place of the device's own (the browser's renderer: a phone's page
    /// gives the app the screen it has). Never set by the Linux renderer, whose frames are compared.
    nonisolated(unsafe) static var asked: CGSize?
    private static let ownSize = CGSize(width: value("width", 402), height: value("height", 874))
    static var width: CGFloat { (asked ?? ownSize).width }
    static var height: CGFloat { (asked ?? ownSize).height }
    static let scale: CGFloat = value("density", 3)
    /// What the status bar and the home indicator keep clear on that phone. On a display asked for, what
    /// an iPhone with a home button keeps clear (upright 20 points of status bar, on its side none): it has
    /// neither the notch nor the indicator.
    static var safeArea: EdgeInsets {
        guard let asked else { return ownSafeArea }
        return EdgeInsets(top: asked.width > asked.height ? 0 : 20, leading: 0, bottom: 0, trailing: 0)
    }
    private static let ownSafeArea: EdgeInsets = {
        guard let a = profile?["safeArea"] as? [Double], a.count == 4 else { return EdgeInsets(top: 62, leading: 0, bottom: 34, trailing: 0) }
        return EdgeInsets(top: a[0], leading: a[1], bottom: a[2], trailing: a[3])
    }()
    /// Where the status bar ends: where a navigation bar begins (the oracle: a navigation stack's bar
    /// at 56.33 in the window, whether the stack fills the screen or begins lower).
    static var statusBarHeight: CGFloat { asked == nil ? ownStatusBarHeight : safeArea.top }
    private static let ownStatusBarHeight: CGFloat = value("statusBarHeight", 56 + 1.0 / 3)
    /// Horizontal and vertical size classes, as the oracle's traits say (a phone in portrait: compact, regular).
    /// A display asked for: a tablet's size is regular both ways, a phone's on its side compact both ways.
    static var sizeClasses: (UserInterfaceSizeClass, UserInterfaceSizeClass) {
        guard let asked else { return ownSizeClasses }
        if min(asked.width, asked.height) >= 600 { return (.regular, .regular) }
        return (.compact, asked.width > asked.height ? .compact : .regular)
    }
    private static let ownSizeClasses: (UserInterfaceSizeClass, UserInterfaceSizeClass) = {
        let named = (profile?["sizeClass"] as? [String]) ?? ["compact", "regular"]
        let of = { (s: String) -> UserInterfaceSizeClass in s == "regular" ? .regular : .compact }
        return (of(named.first ?? "compact"), of(named.last ?? "regular"))
    }()
    /// The window every view is drawn in, an island in its own frame too: the iOS host puts that
    /// frame at the window's top and gives its content no safe area, but a navigation stack inside
    /// still lays out its bar and content in the window (as UIKit's navigation controller does).
    static var window: _HeadlessWindow {
        _HeadlessWindow(size: CGSize(width: width, height: height), safeArea: safeArea, statusBarHeight: statusBarHeight)
    }
    /// The phone's region, as the oracle's simulator records it (its `locale`). Not the process's:
    /// Foundation on Linux reads no locale from the environment (`Locale.current` is en_001).
    /// An app that is not in English is in its own language on that phone, its dates too (motu's recording of
    /// Racoon-Account-Book, run 51936490132: 2026年12月26日).
    static let locale: Locale = {
        guard let own = Bundle.main.object(forInfoDictionaryKey: "CFBundleDevelopmentRegion") as? String, own != "en",
              let language = Locale(identifier: own).language.languageCode?.identifier, language != "en",
              !Bundle.main.localizations.contains(where: { $0 == "en" || $0.hasPrefix("en-") || $0.hasPrefix("en_") }) else { return Locale(identifier: "en_US") }
        return Locale(identifier: "\(language)_US")
    }()
}

/// The view with the phone's settings, as a platform host puts them in its environment: the root a
/// renderer is made with, and every root it is updated to (a root without them is another view, and
/// would lose the phone's locale and window at its first update).
func onPhone(_ view: AnyView) -> AnyView {
    let phone = view.environment(\.locale, Device.locale).environment(\._headlessWindow, Device.window)
    // The engine's own default is regular in both, an iPad's: a phone in portrait is compact in width
    // (the oracle's traits), or an app that adapts shows its iPad layout and its sheets an iPad's form.
    // Always set, in a browser too: its display can change under a view, whose type, so its state, must not.
    return AnyView(phone.environment(\.horizontalSizeClass, Device.sizeClasses.0).environment(\.verticalSizeClass, Device.sizeClasses.1))
}
