// The app's window and what its controllers present: an app of the SwiftUI life cycle has a window too,
// which UIKit code finds from UIApplication (its root controller presents alerts and sheets). SwiftUI's
// UIKitPresenter draws what is presented; a system sheet (a share sheet, a camera) is presented and not drawn.
import AppleStubs
import Foundation

@MainActor public enum UIKitWindow {
    /// Called when a controller presents another, or dismisses it.
    public static var changed: () -> Void = {}

    /// A new window of the app's, with its scene: the one UIApplication answers with.
    @discardableResult public static func open(root: UIViewController = UIViewController(), scene: UIWindowScene = UIWindowScene(), window: UIWindow = UIWindow()) -> UIViewController {
        window.rootViewController = root
        window._stubValues.set("UIWindow.windowScene", scene as UIWindowScene?)
        window._stubValues.set("UIWindow.isKeyWindow", true)
        scene._stubValues.set("UIWindowScene.windows", [window])
        scene._stubValues.set("UIWindowScene.keyWindow", window as UIWindow?)
        scene._stubValues.set("UIScene.activationState", UIScene.ActivationState.foregroundActive)
        let app = UIApplication.shared
        app._stubValues.set("UIApplication.windows", [window])
        app._stubValues.set("UIApplication.keyWindow", window as UIWindow?)
        app._stubValues.set("UIApplication.connectedScenes", Set<UIScene>([scene]))
        return root
    }

    static func present(_ shown: UIViewController, over controller: UIViewController, completion: (() -> Void)?) {
        guard controller.presentedViewController == nil else { return }
        controller._stubValues.set("UIViewController.presentedViewController", shown as UIViewController?)
        shown._stubValues.set("UIViewController.presenting", Weak(controller))
        changed()
        completion?()
    }

    /// What it presents goes; it goes itself when it presents nothing.
    public static func dismiss(_ controller: UIViewController, completion: (() -> Void)? = nil) {
        let over = controller.presentedViewController != nil ? controller : presenting(controller)
        if let over, let shown = over.presentedViewController {
            shown._stubValues.set("UIViewController.presenting", Weak<UIViewController>(nil))
            over._stubValues.set("UIViewController.presentedViewController", nil as UIViewController?)
            changed()
        }
        completion?()
    }

    static func presenting(_ controller: UIViewController) -> UIViewController? {
        (controller._stubValues.stored("UIViewController.presenting") as? Weak<UIViewController>)?.object
    }

    static func add(_ action: UIAlertAction, to alert: UIAlertController) { alert._stubValues.set("UIAlertController.actions", alert.actions + [action]) }

    static func addField(to alert: UIAlertController, _ configure: ((UITextField) -> Void)?) {
        let field = UITextField()
        alert._stubValues.set("UIAlertController.textFields", ((alert.textFields ?? []) + [field]) as [UITextField]?)
        configure?(field)
    }
}
