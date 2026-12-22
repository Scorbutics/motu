// UIKit's names an app calls that the generated stub (UIKit.generated.swift) does not hold: the mined apps
// did not use them, or Swift writes them with Objective-C's selectors. Written by hand, as Behaviour.swift.
import AppleStubs
import Foundation

/// An Objective-C selector, by its name: `#selector(UIResponder.resignFirstResponder)` as an app's sources
/// are compiled here (objc-free.mjs). What takes one answers the names it knows.
public struct Selector: Hashable, ExpressibleByStringLiteral, CustomStringConvertible, Sendable {
    public let description: String
    public init(_ name: String) { description = name }
    public init(stringLiteral name: String) { description = name }
}

extension UIApplication {
    /// Ends the editing of the first responder, set by who draws the text fields (SwiftUI/UIKitHosting.swift).
    public static var _endEditing: @MainActor () -> Void = {}

    /// Sent to the first responder (`to: nil`), the only target there is here.
    @discardableResult
    public func sendAction(_ action: Selector, to target: Any?, from sender: Any?, for event: UIEvent?) -> Bool {
        guard target == nil, action.description == "resignFirstResponder" else { return false }
        Self._endEditing()
        return true
    }

    public func canOpenURL(_ url: URL) -> Bool { ["http", "https"].contains(url.scheme) }

    public func open(_ url: URL, options: [String: Any] = [:], completionHandler: (@MainActor @Sendable (Bool) -> Void)? = nil) {
        Witnesses.record("open", "Opened \(url.absoluteString)")
        completionHandler?(true)
    }
}

extension UIResponder {
    @discardableResult public func becomeFirstResponder() -> Bool { false }
    @discardableResult public func resignFirstResponder() -> Bool { UIApplication._endEditing(); return true }
}

extension UIViewController {
    /// A controller SwiftUI does not draw presents nothing: nothing to dismiss.
    public func dismiss(animated: Bool, completion: (() -> Void)? = nil) { completion?() }
}

extension UIDevice {
    /// The version the engine is measured against (oracle/).
    public var systemName: String { "iOS" }
    public var systemVersion: String { "18.5" }
}

extension UITextField {
    public enum ViewMode: Int, Sendable { case never, whileEditing, unlessEditing, always }
    public var clearButtonMode: ViewMode {
        get { _stubValues.stored("UITextField.clearButtonMode") as? ViewMode ?? .never }
        set { _stubValues.set("UITextField.clearButtonMode", newValue) }
    }
    /// The appearance proxy: what is set on it styles UIKit's own fields, of which none is drawn here.
    public static func appearance() -> UITextField { UITextField() }
}

extension UIColor {
    /// The components it was made from; false for a colour known here by its name alone.
    @discardableResult
    public func getRed(_ red: UnsafeMutablePointer<CGFloat>?, green: UnsafeMutablePointer<CGFloat>?, blue: UnsafeMutablePointer<CGFloat>?, alpha: UnsafeMutablePointer<CGFloat>?) -> Bool {
        guard let c = _stubValues.stored("UIColor.rgba") as? [Double], c.count == 4 else { return false }
        red?.pointee = c[0]; green?.pointee = c[1]; blue?.pointee = c[2]
        alpha?.pointee = _stubValues.stored("UIColor.alpha") as? Double ?? c[3]
        return true
    }
}
