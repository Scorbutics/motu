// UIKit's stub, beyond its empty values (docs/proposals/ios-apple-stubs.md, kind A): what the views motu
// draws (SwiftUI's UIKitHosting) hold, and UIKit's documented defaults for them.
//   UIImage(systemName:) / UIImage(named:) keep the name they were made from;
//   UIActivityIndicatorView animates from startAnimating() to stopAnimating(), and hides when stopped;
//   UILabel shows one line unless told otherwise.
import AppleStubs
import Foundation

enum Behaviour {
    static func value(_ symbol: String, _ arguments: [Any]) -> Any? {
        switch symbol {
        case "UIKit.UILabel.numberOfLines": return 1
        case "UIKit.UIActivityIndicatorView.hidesWhenStopped": return true
        default: return nil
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
        case "UIKit.UIActivityIndicatorView.startAnimating()":
            Arguments.get(arguments, 0, UIActivityIndicatorView.self)?._stubValues.set("UIActivityIndicatorView.isAnimating", true)
        case "UIKit.UIActivityIndicatorView.stopAnimating()":
            Arguments.get(arguments, 0, UIActivityIndicatorView.self)?._stubValues.set("UIActivityIndicatorView.isAnimating", false)
        default:
            break
        }
    }
}
