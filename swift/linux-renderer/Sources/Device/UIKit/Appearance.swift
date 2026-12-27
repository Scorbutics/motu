// A class's appearance proxy: one object, the same each time it is asked for, which keeps what the app sets on
// it. What motu's SwiftUI draws in place of the bar reads it (UITabBar's `isHidden`, which apps with a bar of
// their own set, and its colours; UINavigationBar's title colours and background); other appearances are kept and change nothing that is drawn.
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

    /// What the app said of every tab bar, at the scroll edge or with content under it: iOS 15's appearances, which go before
    /// the attributes set on the bar itself. `barTintColor` is not drawn at the scroll edge (motu's recording of
    /// rick-and-morty, run 52068125286: only where a list goes on under the bar); the view's own background always is.
    public static func motuLook(atScrollEdge: Bool) -> (background: UIColor?, unselected: UIColor?, isOpaque: Bool) {
        guard let bar = Stub.statics.stored("UITabBar.appearance") as? UITabBar else { return (nil, nil, false) }
        func own(_ key: String) -> UITabBarAppearance? { bar._stubValues.stored("UITabBar." + key) as? UITabBarAppearance }
        func color(_ key: String) -> UIColor? { bar._stubValues.stored(key) as? UIColor }
        let look = atScrollEdge ? own("scrollEdgeAppearance") : own("standardAppearance")
        let background = look?._stubValues.stored("UIBarAppearance.backgroundColor") as? UIColor
            ?? (atScrollEdge || look != nil ? nil : color("UITabBar.barTintColor")) ?? color("UIView.backgroundColor")
        return (background, color("UITabBar.unselectedItemTintColor"), bar._stubValues.stored("UITabBar.isTranslucent") as? Bool == false)
    }
}

extension UINavigationBar {
    /// What the app said of every navigation bar, at the scroll edge or with content under it: iOS 15's appearances, which
    /// go before the attributes set on the bar itself. With no scroll edge appearance, that one is the standard one with
    /// no background, as UIKit documents.
    public static func motuLook(atScrollEdge: Bool) -> (title: UIColor?, largeTitle: UIColor?, background: UIColor?) {
        guard let bar = Stub.statics.stored("UINavigationBar.appearance") as? UINavigationBar else { return (nil, nil, nil) }
        func own(_ key: String) -> UINavigationBarAppearance? {
            bar._stubValues.stored("UINavigationBar." + key) as? UINavigationBarAppearance
        }
        func color(_ holder: StubValues?, _ key: String) -> UIColor? {
            (holder?.stored(key) as? [NSAttributedString.Key: Any])?[.foregroundColor] as? UIColor
        }
        let edge = atScrollEdge ? own("scrollEdgeAppearance") : nil
        let look = edge ?? own("standardAppearance")
        let background = atScrollEdge && edge == nil ? nil : look?._stubValues.stored("UIBarAppearance.backgroundColor") as? UIColor
        guard let look else {
            return (color(bar._stubValues, "UINavigationBar.titleTextAttributes"),
                    color(bar._stubValues, "UINavigationBar.largeTitleTextAttributes"),
                    atScrollEdge ? nil : bar._stubValues.stored("UINavigationBar.barTintColor") as? UIColor)
        }
        return (color(look._stubValues, "UINavigationBarAppearance.titleTextAttributes"),
                color(look._stubValues, "UINavigationBarAppearance.largeTitleTextAttributes"), background)
    }
}
