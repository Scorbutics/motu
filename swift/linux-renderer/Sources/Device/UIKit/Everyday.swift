import AppleAdditions
import Foundation
// UIKit hands its notifications on: an app that imports SwiftUI alone asks for them (MoneyTracker, CoffApp).
@_exported import UserNotifications

// What UIKit's Swift overlay adds to its classes (its public interface), and what an app draws of them.

public protocol _UIKitNumericRawRepresentable: Comparable, RawRepresentable where RawValue: Comparable & Numeric {}
extension _UIKitNumericRawRepresentable {
    public static func < (a: Self, b: Self) -> Bool { a.rawValue < b.rawValue }
    public static func + (a: Self, b: RawValue) -> Self { Self(rawValue: a.rawValue + b)! }
    public static func + (a: RawValue, b: Self) -> Self { Self(rawValue: a + b.rawValue)! }
    public static func - (a: Self, b: RawValue) -> Self { Self(rawValue: a.rawValue - b)! }
    public static func - (a: Self, b: Self) -> RawValue { a.rawValue - b.rawValue }
    public static func += (a: inout Self, b: RawValue) { a = a + b }
    public static func -= (a: inout Self, b: RawValue) { a = a - b }
}
extension UIFont.Weight: _UIKitNumericRawRepresentable {}
extension UIFont.Width: _UIKitNumericRawRepresentable {}
extension UILayoutPriority: _UIKitNumericRawRepresentable {}
extension UIWindow.Level: _UIKitNumericRawRepresentable {}

// `#colorLiteral` and `#imageLiteral`, written by Xcode's editor. (A literal's initializer is `required`, which an
// extension cannot write: the class makes itself.)
extension UIColor {
    public static func _literal(red: Float, green: Float, blue: Float, alpha: Float) -> UIColor { UIColor(red: CGFloat(red), green: CGFloat(green), blue: CGFloat(blue), alpha: CGFloat(alpha)) }
}
extension UIImage {
    public static func _literal(resourceName name: String) -> UIImage { UIImage(named: name) ?? UIImage() }
}

extension UIImage: NSItemProviderWriting {
    public nonisolated static var writableTypeIdentifiersForItemProvider: [String] { ["public.png", "public.jpeg"] }
    public nonisolated func loadData(withTypeIdentifier type: String, forItemProviderCompletionHandler done: @escaping @Sendable (Data?, (any Error)?) -> Void) -> Progress? { done(type == "public.jpeg" ? jpegData(compressionQuality: 1) : pngData(), nil); return nil }
}
extension UIColor: NSItemProviderWriting {
    public nonisolated static var writableTypeIdentifiersForItemProvider: [String] { ["com.apple.uikit.color"] }
    public nonisolated func loadData(withTypeIdentifier type: String, forItemProviderCompletionHandler done: @escaping @Sendable (Data?, (any Error)?) -> Void) -> Progress? { done(nil, CocoaError(.featureUnsupported)); return nil }
}
extension UIImage: NSItemProviderReading {
    public nonisolated static var readableTypeIdentifiersForItemProvider: [String] { ["public.png", "public.jpeg", "public.image"] }
    public nonisolated static func object(withItemProviderData data: Data, typeIdentifier: String) throws -> Self {
        guard let image = UIImage(data: data) as? Self else { throw CocoaError(.coderReadCorrupt) }
        return image
    }
}
extension NSAttributedString {
    /// The one character a picture stands at in a text, and the picture.
    public convenience init(attachment: NSTextAttachment) { self.init(string: "\u{FFFC}", attributes: [.attachment: attachment]) }
}
// (Its reading and writing are in the class: `members` in oracle/stubs/frameworks.json.)
extension UIColor: NSSecureCoding { public class var supportsSecureCoding: Bool { true } }

extension UIEdgeInsets: Equatable { public static func == (a: Self, b: Self) -> Bool { a.top == b.top && a.left == b.left && a.bottom == b.bottom && a.right == b.right } }
