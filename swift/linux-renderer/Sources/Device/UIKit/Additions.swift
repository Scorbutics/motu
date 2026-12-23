// UIKit's names an app calls that the generated stub (UIKit.generated.swift) does not hold: the mined apps
// did not use them, or Swift writes them with Objective-C's selectors. Written by hand, as Behaviour.swift.
// What the stub declares is answered in Behaviour.swift (Selector is AppleAdditions').
import AppleStubs
import Foundation

extension UIApplication {
    /// Ends the editing of the first responder, set by who draws the text fields (SwiftUI/UIKitHosting.swift).
    public static var _endEditing: @MainActor () -> Void = {}
}
