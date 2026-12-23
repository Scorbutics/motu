// A class's appearance proxy: one object, the same each time it is asked for, which keeps what the app sets on
// it. What motu's SwiftUI draws in place of the bar reads it (UITabBar's `isHidden`, which apps with a bar of
// their own set); other appearances are kept and change nothing that is drawn.
import AppleStubs

extension UIAppearance where Self: UIView {
    public static func appearance() -> Self {
        let key = "\(Self.self).appearance"
        if let proxy = Stub.statics.stored(key) as? Self { return proxy }
        let proxy = _stubMake() as! Self
        Stub.statics.set(key, proxy)
        return proxy
    }
}

extension UITabBar {
    /// Whether the app hid every tab bar.
    public static var motuIsHidden: Bool { (Stub.statics.stored("UITabBar.appearance") as? UITabBar)?.isHidden ?? false }
}
