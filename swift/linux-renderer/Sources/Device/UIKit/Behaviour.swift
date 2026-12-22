// UIKit's stub, beyond its empty values (docs/proposals/ios-apple-stubs.md, kind A): what the views motu
// draws (SwiftUI's UIKitHosting) hold, and UIKit's documented defaults for them.
//   UIImage(systemName:) / UIImage(named:) keep the name they were made from;
//   UIActivityIndicatorView animates from startAnimating() to stopAnimating(), and hides when stopped;
//   UILabel shows one line unless told otherwise;
//   a UIColor keeps what it was made from (components, a catalog name, a system colour's name, an alpha
//   applied after), which SwiftUI's Color(uiColor:) draws;
//   the general pasteboard holds the clipboard knob (Android's name; absent: empty, as a fresh Simulator's),
//   and what the app copies, as a witness.
import AppleStubs
import Foundation

enum Behaviour {
    static func value(_ symbol: String, _ arguments: [Any]) -> Any? {
        switch symbol {
        case "UIKit.UILabel.numberOfLines": return 1
        case "UIKit.UIActivityIndicatorView.hidesWhenStopped": return true
        case "UIKit.UIPasteboard.string":
            return Knobs.value("clipboard") as? String
        case "UIKit.UIColor.withAlphaComponent(_:)":
            guard let base = Arguments.get(arguments, 0, UIColor.self), let alpha = Arguments.get(arguments, 1, CGFloat.self) else { return nil }
            let color = UIColor()
            for key in ["UIColor.rgba", "UIColor.named", "UIColor.system"] {
                if let v = base._stubValues.stored(key) { color._stubValues.set(key, v) }
            }
            color._stubValues.set("UIColor.alpha", Double(alpha))
            return color
        default:
            // A notification's name, each its own (`UIResponder.keyboardWillShowNotification`).
            if symbol.hasSuffix("Notification"), arguments.isEmpty, let last = symbol.split(separator: ".").last {
                return NSNotification.Name("UI" + last.prefix(1).uppercased() + last.dropFirst())
            }
            // A class colour (UIColor.systemBlue, .label…): one that knows its name.
            if symbol.hasPrefix("UIKit.UIColor."), arguments.isEmpty {
                let color = UIColor()
                color._stubValues.set("UIColor.system", String(symbol.dropFirst("UIKit.UIColor.".count)))
                return color
            }
            return nil
        }
    }

    static func call(_ symbol: String, _ arguments: [Any]) {
        switch symbol {
        case "UIKit.UIImage.init(systemName:)", "UIKit.UIImage.init(systemName:withConfiguration:)", "UIKit.UIImage.init(systemName:compatibleWith:)":
            if let image = Arguments.get(arguments, 0, UIImage.self), let name = Arguments.get(arguments, 1, String.self) {
                image._stubValues.set("UIImage.systemName", name)
            }
        case "UIKit.UIImage.init(named:)", "UIKit.UIImage.init(named:in:compatibleWith:)", "UIKit.UIImage.init(named:in:with:)":
            if let image = Arguments.get(arguments, 0, UIImage.self), let name = Arguments.get(arguments, 1, String.self) {
                image._stubValues.set("UIImage.named", name)
            }
        case "UIKit.UIColor.init(red:green:blue:alpha:)":
            if let color = Arguments.get(arguments, 0, UIColor.self) {
                color._stubValues.set("UIColor.rgba", (1...4).map { Double(Arguments.get(arguments, $0, CGFloat.self) ?? 0) })
            }
        case "UIKit.UIColor.init(white:alpha:)":
            if let color = Arguments.get(arguments, 0, UIColor.self) {
                let w = Double(Arguments.get(arguments, 1, CGFloat.self) ?? 0), a = Double(Arguments.get(arguments, 2, CGFloat.self) ?? 1)
                color._stubValues.set("UIColor.rgba", [w, w, w, a])
            }
        case "UIKit.UIColor.init(named:)", "UIKit.UIColor.init(named:in:compatibleWith:)":
            if let color = Arguments.get(arguments, 0, UIColor.self), let name = Arguments.get(arguments, 1, String.self) {
                color._stubValues.set("UIColor.named", name)
            }
        case "UIKit.UIPasteboard.string=":
            let text = Arguments.get(arguments, 1, String.self)
            Knobs.set(["clipboard": text as Any])
            Witnesses.record("clipboard", text.map { "Copied “\($0)”" } ?? "Cleared the clipboard")
        case "UIKit.UIActivityIndicatorView.startAnimating()":
            Arguments.get(arguments, 0, UIActivityIndicatorView.self)?._stubValues.set("UIActivityIndicatorView.isAnimating", true)
        case "UIKit.UIActivityIndicatorView.stopAnimating()":
            Arguments.get(arguments, 0, UIActivityIndicatorView.self)?._stubValues.set("UIActivityIndicatorView.isAnimating", false)
        default:
            break
        }
    }
}
