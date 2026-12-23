import Foundation
#if os(WASI)
import MotuCombine // posting by name
#endif
import MotuProtocol
@_spi(Headless) import OpenSwiftUI
import SwiftUI
import UIKit

/// The page's keyboard on an iOS app: what a person types goes to the field being edited (the engine's
/// `_HeadlessTextInput`), as iOS's keyboard sends it. The page shows its own keyboard while the app wants
/// one (each frame says so); none is drawn on the phone.
enum Keyboard {
    static var isWanted: Bool { MainActor.assumeIsolated { _HeadlessTextInput.isEditing } }

    /// A new app: no field edited; what UIKit does as a field begins and ends to be edited, done here.
    @MainActor
    static func attach() {
        _HeadlessTextInput.reset()
        _HeadlessTextInput.onChange = { isEditing in
            for name in isEditing
                ? [UIResponder.keyboardWillShowNotification, UIResponder.keyboardDidShowNotification]
                : [UIResponder.keyboardWillHideNotification, UIResponder.keyboardDidHideNotification] {
                NotificationCenter.default.post(name: name, object: nil)
            }
        }
        UIApplication._endEditing = { _HeadlessTextInput.end() }
    }

    /// `{action: "text", text, composing?}`, `{action: "key", key}` (a KeyboardEvent's `code`).
    @MainActor
    static func type(_ msg: Nrp.Message, action: String) throws {
        // Nothing edited: a key pressed on a phone with no field to take it does nothing.
        guard _HeadlessTextInput.isEditing else { return }
        if action == "text" {
            _HeadlessTextInput.insert(msg["text"] as? String ?? "", composing: msg["composing"] as? Bool ?? false)
            return
        }
        switch msg["key"] as? String ?? "" {
        case "Backspace": _HeadlessTextInput.deleteBackward()
        case "Enter", "NumpadEnter": _HeadlessTextInput.submit()
        case "Escape": _HeadlessTextInput.end()
        // The arrows, Tab and shortcuts: the engine's caret stays at the text's end.
        default: break
        }
    }
}
