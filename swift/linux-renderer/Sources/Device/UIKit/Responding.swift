// UIKit's first responder, and what a text view of UIKit's tells its delegate while it is edited. The keyboard
// is SwiftUI's (UIKitText.swift draws the text views and hands on what is typed).
//   A delegate's "should" is asked as UIKit asks it, and is yes when it does not say.
//   NOT HERE: an observer or a target named by a selector is not told: nothing on Linux calls a method by its name.
import AppleStubs
import AppleAdditions
import Foundation

@MainActor
public enum UIKitResponding {
    private static var held = Weak<UIResponder>(nil)

    /// The first responder.
    public static var first: UIResponder? { held.object }

    /// Tells who draws a responder that it became the first one, or is no more.
    public static func onChange(of responder: UIResponder, _ change: (@MainActor () -> Void)?) {
        responder._stubValues.set("UIResponder.changed", change as Any)
    }
    private static func changed(_ responder: UIResponder) {
        (responder._stubValues.stored("UIResponder.changed") as? @MainActor () -> Void)?()
    }

    /// Ends whatever is edited, as `sendAction(#selector(resignFirstResponder), to: nil, …)` does. SwiftUI's own
    /// fields are no UIKit responders: `endEditing` is set by who has them.
    public static var endEditing: () -> Void = {}

    static func become(_ responder: UIResponder) -> Bool {
        if first === responder { return true }
        let allowed: Bool = switch responder {
        case let field as UITextField: field.isEnabled && (field.delegate?.textFieldShouldBeginEditing(field) ?? true)
        case let view as UITextView: view.isEditable && (view.textDelegate?.textViewShouldBeginEditing(view) ?? true)
        case let bar as UISearchBar: bar.delegate?.searchBarShouldBeginEditing(bar) ?? true
        default: responder.canBecomeFirstResponder
        }
        guard allowed else { return false }
        if let last = first, !resign(last) { return false }
        held = Weak(responder)
        switch responder {
        case let field as UITextField:
            field.delegate?.textFieldDidBeginEditing(field)
            NotificationCenter.default.post(name: UITextField.textDidBeginEditingNotification, object: field)
        case let view as UITextView:
            view.textDelegate?.textViewDidBeginEditing(view)
            NotificationCenter.default.post(name: UITextView.textDidBeginEditingNotification, object: view)
        case let bar as UISearchBar: bar.delegate?.searchBarTextDidBeginEditing(bar)
        default: break
        }
        changed(responder)
        return true
    }

    static func resign(_ responder: UIResponder) -> Bool {
        guard first === responder else { return true }
        let allowed: Bool = switch responder {
        case let field as UITextField: field.delegate?.textFieldShouldEndEditing(field) ?? true
        case let view as UITextView: view.textDelegate?.textViewShouldEndEditing(view) ?? true
        case let bar as UISearchBar: bar.delegate?.searchBarShouldEndEditing(bar) ?? true
        default: true
        }
        guard allowed else { return false }
        held = Weak(nil)
        switch responder {
        case let field as UITextField:
            field.delegate?.textFieldDidEndEditing(field)
            field.delegate?.textFieldDidEndEditing(field, reason: .committed)
            NotificationCenter.default.post(name: UITextField.textDidEndEditingNotification, object: field)
        case let view as UITextView:
            view.textDelegate?.textViewDidEndEditing(view)
            NotificationCenter.default.post(name: UITextView.textDidEndEditingNotification, object: view)
        case let bar as UISearchBar: bar.delegate?.searchBarTextDidEndEditing(bar)
        default: break
        }
        changed(responder)
        return true
    }

    /// The text of a view that is edited, before and after its keyboard changed it.
    public static func text(of view: UIView) -> String {
        switch view {
        case let field as UITextField: field.text ?? ""
        case let view as UITextView: view.text ?? ""
        case let bar as UISearchBar: bar.text ?? ""
        default: ""
        }
    }

    public static func typed(_ text: String, in view: UIView) {
        let old = self.text(of: view)
        guard text != old else { return }
        // What was replaced, as UIKit names it: a range of the old text, and what is there now.
        let shared = old.commonPrefix(with: text, options: .literal)
        let range = NSRange(location: shared.utf16.count, length: old.utf16.count - shared.utf16.count)
        let new = String(text.dropFirst(shared.count))
        switch view {
        case let field as UITextField:
            guard field.delegate?.textField(field, shouldChangeCharactersIn: range, replacementString: new) ?? true else { break }
            field.text = text
            field.delegate?.textFieldDidChangeSelection(field)
            NotificationCenter.default.post(name: UITextField.textDidChangeNotification, object: field)
        case let view as UITextView:
            guard view.textDelegate?.textView(view, shouldChangeTextIn: range, replacementText: new) ?? true else { break }
            view.text = text
            view.textDelegate?.textViewDidChange(view)
            view.textDelegate?.textViewDidChangeSelection(view)
            NotificationCenter.default.post(name: UITextView.textDidChangeNotification, object: view)
        case let bar as UISearchBar:
            guard bar.delegate?.searchBar(bar, shouldChangeTextIn: range, replacementText: new) ?? true else { break }
            bar.text = text
            bar.delegate?.searchBar(bar, textDidChange: text)
        default: break
        }
        changed(view)
    }

    /// The keyboard comes up, `height` points tall, or goes (0): the notifications UIKit posts, their frames in the screen.
    public static func keyboard(_ height: CGFloat, in screen: CGSize) {
        func frame(_ height: CGFloat) -> CGRect { CGRect(x: 0, y: screen.height - height, width: screen.width, height: max(height, keyboard)) }
        let isUp = height > 0
        let info: [AnyHashable: Any] = [
            "UIKeyboardFrameBeginUserInfoKey": isUp ? frame(0) : frame(keyboard), UIResponder.keyboardFrameEndUserInfoKey: frame(height),
            UIResponder.keyboardAnimationDurationUserInfoKey: 0.25, UIResponder.keyboardAnimationCurveUserInfoKey: 7, "UIKeyboardIsLocalUserInfoKey": true,
        ]
        if isUp { keyboard = height }
        let will = isUp ? UIResponder.keyboardWillShowNotification : UIResponder.keyboardWillHideNotification
        let did = isUp ? UIResponder.keyboardDidShowNotification : UIResponder.keyboardDidHideNotification
        for name in [UIResponder.keyboardWillChangeFrameNotification, will] { NotificationCenter.default.post(name: name, object: nil, userInfo: info) }
        DispatchQueue.main.asyncAfter(deadline: .now() + 0.25) {
            for name in [NSNotification.Name("UIKeyboardDidChangeFrameNotification"), did] { NotificationCenter.default.post(name: name, object: nil, userInfo: info) }
        }
    }
    private static var keyboard: CGFloat = 0

    /// The return key. The view stays the first responder unless its delegate has it resign.
    public static func submitted(_ view: UIView) {
        switch view {
        case let field as UITextField: _ = field.delegate?.textFieldShouldReturn(field)
        case let bar as UISearchBar: bar.delegate?.searchBarSearchButtonClicked(bar)
        default: break
        }
    }

    /// Notifications and their keys have the names UIKit's have: UIResponder.keyboardWillShowNotification is
    /// "UIKeyboardWillShowNotification".
    nonisolated static func value(_ name: Substring, _ a: [Any]) -> Any? {
        if name.hasPrefix("UIResponder.keyboard") {
            let raw = "UIKeyboard" + name.dropFirst("UIResponder.keyboard".count)
            if name.hasSuffix("Notification") { return NSNotification.Name(raw) }
            return raw
        }
        if name.hasSuffix("EditingNotification") || name.hasSuffix("textDidChangeNotification") {
            return NSNotification.Name(name.replacingOccurrences(of: ".t", with: "T"))
        }
        if let dot = name.firstIndex(of: "."), ["UITextFieldDelegate", "UITextViewDelegate", "UISearchBarDelegate"].contains(name[..<dot]),
           name.contains("Should") || name.contains("shouldChange") { return true }
        // Asked on other threads too: an image's scale, as it is decoded.
        guard Thread.isMainThread else { return nil }
        return MainActor.assumeIsolated {
            switch name {
            case "UIResponder.becomeFirstResponder()": return Arguments.get(a, 0, UIResponder.self).map(become)
            case "UIResponder.resignFirstResponder()": return Arguments.get(a, 0, UIResponder.self).map(resign)
            case "UIResponder.isFirstResponder", "UITextField.isEditing":
                return Arguments.get(a, 0, UIResponder.self).map { $0 === first }
            case "UIView.endEditing(_:)":
                // The view, or what is in it. (The window ends whatever is edited.)
                guard let view = Arguments.get(a, 0, UIView.self) else { return false }
                if view is UIWindow { endEditing(); return first.map(resign) ?? true }
                guard let first = first as? UIView, first === view || first.isDescendant(of: view) else { return false }
                return resign(first)
            case "UIApplication.sendAction(_:to:from:for:)":
                guard (a[1] as? Selector)?.description.hasPrefix("resignFirstResponder") == true else { return nil }
                endEditing()
                return first.map(resign) ?? true
            case "UITextView.isEditable", "UITextView.isSelectable", "UISearchBar.isEnabled", "UIControl.isEnabled": return true
            case "UITextView.textContainerInset": return UIEdgeInsets(top: 8, left: 0, bottom: 8, right: 0)
            case "UITextView.text": return "" as String?
            default: return nil
            }
        }
    }
}

// Declared for iOS alone, which the generated file leaves out.
extension UISearchBar {
    public var searchBarStyle: UISearchBar.Style {
        get { (_stubValues.stored("UISearchBar.searchBarStyle") as? UISearchBar.Style) ?? .default }
        set { _stubValues.set("UISearchBar.searchBarStyle", newValue) }
    }
    public var showsCancelButton: Bool {
        get { (_stubValues.stored("UISearchBar.showsCancelButton") as? Bool) ?? false }
        set { _stubValues.set("UISearchBar.showsCancelButton", newValue); UIKitResponding.redraw(self) }
    }
    public var showsBookmarkButton: Bool {
        get { (_stubValues.stored("UISearchBar.showsBookmarkButton") as? Bool) ?? false }
        set { _stubValues.set("UISearchBar.showsBookmarkButton", newValue) }
    }
    public var showsScopeBar: Bool {
        get { (_stubValues.stored("UISearchBar.showsScopeBar") as? Bool) ?? false }
        set { _stubValues.set("UISearchBar.showsScopeBar", newValue) }
    }
}

extension UIKitResponding {
    static func redraw(_ responder: UIResponder) { changed(responder) }
}

extension UITextView {
    /// Its delegate as a text view's: the property is its scroll view's.
    fileprivate var textDelegate: (any UITextViewDelegate)? { delegate as? any UITextViewDelegate }
}
