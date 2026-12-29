import AppleAdditions
import Foundation

// What the generated declarations leave out, with no more than its value.

extension UICalendarView.Decoration {
    /// A dot. No calendar view is drawn.
    public static func `default`(color: UIColor? = nil, size: UICalendarView.DecorationSize = .medium) -> UICalendarView.Decoration { UICalendarView.Decoration() }
}

/// One object that is both: optional in each, its window is neither's.
extension UIApplicationDelegate where Self: UIWindowSceneDelegate {
    public var window: UIWindow? { get { nil } set {} }
}

// MARK: - What the generated file leaves out

/// There is no photo library to save to: nothing is written, and the completion selector is not called.
@MainActor @preconcurrency public func UIImageWriteToSavedPhotosAlbum(_ image: UIImage, _ completionTarget: Any?, _ completionSelector: Selector?, _ contextInfo: UnsafeMutableRawPointer?) {}

extension UITargetedDragPreview {
    public func retargetedPreview(with newTarget: UIDragPreviewTarget) -> UITargetedDragPreview {
        UITargetedDragPreview(view: view, parameters: parameters, target: newTarget)
    }
}

/// Who asks to be told of a trait's change by a closure. No trait changes while the app runs.
@MainActor @preconcurrency public protocol _TraitRegistering: AnyObject {}
extension UIView: _TraitRegistering {}
extension UIViewController: _TraitRegistering {}
extension UIPresentationController: _TraitRegistering {}
extension UIWindowScene: _TraitRegistering {}
private final class TraitRegistration: UITraitChangeRegistration {}
extension _TraitRegistering {
    public typealias TraitChangeHandler<Changed> = (Changed, UITraitCollection) -> Void
    @discardableResult public func registerForTraitChanges(_ traits: [UITrait], handler: @escaping TraitChangeHandler<Self>) -> any UITraitChangeRegistration { TraitRegistration() }
}

extension UIImage {
    public var accessibilityIdentifier: String? {
        get { _stubValues.stored("UIImage.accessibilityIdentifier") as? String }
        set { _stubValues.set("UIImage.accessibilityIdentifier", newValue) }
    }
}
extension UIBarItem {
    public var accessibilityIdentifier: String? {
        get { _stubValues.stored("UIBarItem.accessibilityIdentifier") as? String }
        set { _stubValues.set("UIBarItem.accessibilityIdentifier", newValue) }
    }
}
extension UIApplication {
    /// `UIApplication.value(forKeyPath: "sharedApplication")`, as an extension's code asks for the app.
    public class func value(forKeyPath keyPath: String) -> Any? { keyPath == "sharedApplication" ? shared : nil }
    public class func value(forKey key: String) -> Any? { value(forKeyPath: key) }
}
/// What holds a presented controller is told as any container is: it lays nothing out again here.
extension UIPresentationController {
    open var preferredContentSize: CGSize { presentedViewController.preferredContentSize }
}
extension UIView: UIAccessibilityIdentification {
    public var accessibilityIdentifier: String? {
        get { _stubValues.stored("UIView.accessibilityIdentifier") as? String }
        set { _stubValues.set("UIView.accessibilityIdentifier", newValue) }
    }
}

extension CGColorSpace {
    /// Whether it can be drawn into: the ones there are here can.
    public var supportsOutput: Bool { true }
}

// MARK: - Text from a document

extension NSAttributedString {
    /// A document's text. Of HTML its text alone, a line for each block, as WebKit lays it out; its looks are left out.
    public convenience init(data: Data, options: [DocumentReadingOptionKey: Any] = [:], documentAttributes dict: UnsafeMutablePointer<NSDictionary?>?) throws {
        let encoding = (options[.characterEncoding] as? UInt).map(String.Encoding.init(rawValue:)) ?? .utf8
        guard let text = String(data: data, encoding: encoding) ?? String(data: data, encoding: .isoLatin1) else { throw CocoaError(.fileReadInapplicableStringEncoding) }
        let isHTML = (options[.documentType] as? DocumentType) == .html || (options[.documentType] == nil && text.contains("<html"))
        self.init(string: isHTML ? Self.text(html: text) : text)
    }

    private static func text(html: String) -> String {
        func replacing(_ text: String, _ pattern: String, _ with: String) -> String { text.replacingOccurrences(of: pattern, with: with, options: [.regularExpression, .caseInsensitive]) }
        var text = replacing(html, "<(script|style|head|title)\\b[\\s\\S]*?</\\1>|<!--[\\s\\S]*?-->", "")
        text = replacing(text, "\\s+", " ")
        text = replacing(text, " ?<li\\b[^>]*> ?", "\n\t\u{2022}\t")
        text = replacing(text, " ?<br\\s*/?> ?| ?</(p|div|h[1-6]|ul|ol|tr|blockquote|pre)> ?", "\n")
        text = replacing(text, "<[^>]+>", "")
        for (name, character) in ["lt": "<", "gt": ">", "quot": "\"", "apos": "'", "nbsp": "\u{a0}", "hellip": "\u{2026}", "mdash": "\u{2014}", "ndash": "\u{2013}", "lsquo": "\u{2018}", "rsquo": "\u{2019}", "ldquo": "\u{201c}", "rdquo": "\u{201d}", "copy": "\u{a9}", "reg": "\u{ae}", "trade": "\u{2122}", "bull": "\u{2022}", "middot": "\u{b7}", "euro": "\u{20ac}", "pound": "\u{a3}"] {
            text = text.replacingOccurrences(of: "&\(name);", with: character)
        }
        var out = "", rest = text[...]
        while let at = rest.range(of: "&#[xX]?[0-9a-fA-F]+;", options: .regularExpression) {
            let code = rest[at].dropFirst(2).dropLast(), isHex = code.first == "x" || code.first == "X"
            out += rest[..<at.lowerBound]
            if let scalar = UInt32(isHex ? code.dropFirst() : code, radix: isHex ? 16 : 10).flatMap(Unicode.Scalar.init) { out.unicodeScalars.append(scalar) }
            rest = rest[at.upperBound...]
        }
        return (out + rest).replacingOccurrences(of: "&amp;", with: "&").trimmingCharacters(in: CharacterSet(charactersIn: " "))
    }
}

extension UITab { public var accessibilityIdentifier: String? { get { nil } set {} } }
extension UISplitViewController.Column {
    /// iOS 26's own: no column is one here.
    public static var inspector: UISplitViewController.Column { .compact }
}
extension UIAccessibilityTraits: OptionSet {}

extension UIView { public var isSpringLoaded: Bool { get { false } set {} } }
