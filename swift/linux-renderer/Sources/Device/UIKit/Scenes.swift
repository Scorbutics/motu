// The scene an app's window is in: the app delegate is asked for its configuration, and the delegate that names
// is made, connected and told.
import AppleStubs
import Foundation

extension UISceneConfiguration {
    /// `delegateClass = T.self`, with how to make one: Linux's NSObject cannot be made from its type alone
    /// (objc-free.mjs writes it so).
    public var motuDelegate: (AnyClass, @MainActor () -> any UISceneDelegate) {
        get { fatalError("only written") }
        set {
            delegateClass = newValue.0
            _stubValues.set("UISceneConfiguration.motuDelegate", newValue.1)
        }
    }
}

extension UIKitWindow {
    /// Connects the app's scene, as iOS does once the app launched: the delegate it is given, if the app names one.
    public static func connect() -> (any UISceneDelegate)? {
        let app = UIApplication.shared
        guard let scene = app.connectedScenes.first, let delegate = app.delegate else { return nil }
        let session = UISceneSession(), options = UIScene.ConnectionOptions()
        let configuration = delegate.application(app, configurationForConnecting: session, options: options)
        guard let make = configuration._stubValues.stored("UISceneConfiguration.motuDelegate") as? @MainActor () -> any UISceneDelegate else { return nil }
        let made = make()
        scene.delegate = made
        made.scene(scene, willConnectTo: session, options: options)
        made.sceneWillEnterForeground(scene)
        made.sceneDidBecomeActive(scene)
        return made
    }
}
