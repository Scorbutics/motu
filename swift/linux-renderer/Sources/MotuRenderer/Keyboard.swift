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

    /// A new app: no field edited; what UIKit says as a field begins and ends to be edited, said here. The keyboard is
    /// drawn, as iOS's is, but in a browser, whose page shows its own.
    @MainActor
    static func attach() {
        _HeadlessTextInput.reset()
        #if !os(WASI)
        _HeadlessTextInput.showsKeyboard = true
        #endif
        // `resignFirstResponder` sent to no one, as SwiftUI apps put the keyboard away.
        UIKitResponding.endEditing = { _HeadlessTextInput.end() }
        _HeadlessTextInput.onChange = { isUp in
            UIKitResponding.keyboard(isUp ? _HeadlessTextInput.keyboardHeight : 0, in: CGSize(width: Device.width, height: Device.height))
        }
    }

    /// `{action: "text", text, composing?}`, `{action: "key", key}` (a KeyboardEvent's `code`).
    @MainActor
    static func type(_ msg: Nrp.Message, action: String) throws {
        // Nothing edited: a key pressed on a phone with no field to take it does nothing.
        guard _HeadlessTextInput.isEditing else { return }
        if let text = msg["text"] as? String {
            _HeadlessTextInput.insert(text, composing: msg["composing"] as? Bool ?? false)
            return
        }
        switch msg["key"] as? String ?? "" {
        case "Backspace", "backspace", "delete": _HeadlessTextInput.deleteBackward()
        case "Enter", "NumpadEnter", "enter", "return": _HeadlessTextInput.submit()
        case "Escape": _HeadlessTextInput.end()
        // The arrows, Tab and shortcuts: the engine's caret stays at the text's end.
        case let key where key.count == 1 && action == "key": _HeadlessTextInput.insert(key)
        default: break
        }
    }
}
