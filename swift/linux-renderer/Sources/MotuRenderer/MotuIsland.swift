import Foundation
import MotuProtocol
@_spi(Headless) import OpenSwiftUI
import SwiftUI
import UIKit

/// Reports one of the island's closures being called: its parameter name and the arguments.
public typealias MotuEmit = (_ name: String, _ args: [Any]) -> Void

/// One entry of a generated registry (motu-ios-registry): how to build the app's view from a seed.
public struct MotuIsland {
    public let inputs: [String]
    public let outputs: [String]
    /// The island is a whole app: drawn on the whole screen, safe areas included, as its window is.
    public let fillsScreen: Bool
    /// The states the app can START in besides a fresh install, by name (a screen's `nativeApp({ state })`):
    /// each fills the app's data through the app's own code, once its delegate has launched.
    public var states: [String: @MainActor () -> Void] = [:]
    let make: (Seed, @escaping MotuEmit) throws -> AnyView

    public init(inputs: [String], outputs: [String], make: @escaping (Seed, @escaping MotuEmit) throws -> AnyView) {
        self.inputs = inputs
        self.outputs = outputs
        fillsScreen = false
        self.make = make
    }

    /// The app as it starts: what its own `body` puts in its first window.
    public init<A: App>(app: @escaping () -> A) {
        inputs = []
        outputs = []
        fillsScreen = true
        make = { _, _ in
            // Its window is there when its content is made, and its delegate has launched: UIKit code looks for it.
            let app = app()
            let root = MainActor.assumeIsolated {
                SymbolNames.exists = _HeadlessSymbolNames.exists
                NamedImages.exists = _HeadlessNamedImages.exists
                NamedImages.size = _HeadlessNamedImages.size
                _HeadlessTabBar.isHiddenByDefault = { UITabBar.motuIsHidden }
                _HeadlessTabBar.look = { atScrollEdge in
                    let look = UITabBar.motuLook(atScrollEdge: atScrollEdge)
                    return .init(background: look.background.map { Color(uiColor: $0) }, unselected: look.unselected.map { Color(uiColor: $0) }, isOpaque: look.isOpaque)
                }
                _HeadlessNavigationBar.look = { atScrollEdge in
                    let look = UINavigationBar.motuLook(atScrollEdge: atScrollEdge)
                    return .init(titleColor: look.title.map { Color(uiColor: $0) }, largeTitleColor: look.largeTitle.map { Color(uiColor: $0) },
                                 background: look.background.map { Color(uiColor: $0) })
                }
                let root = UIKitWindow.open()
                MotuApp.launch(app)
                return root
            }
            let delegates = AppDelegates()
            let content = _HeadlessAppRoot(app: app) { scenes in
                if let window = MotuApp.windowContent(of: scenes) { return delegates.around(window) }
                let problem = "\(A.self)'s body has no window whose content is a view"
                Log.say("motu-linux: \(problem)")
                return AnyView(Text(verbatim: problem))
            }
            return AnyView(UIKitPresenter(controller: root, content: AnyView(content)))
        }
    }

    /// An app of the UIKit life cycle, as it starts: its scene delegate is connected to a scene, as iOS
    /// does, and the window it makes is read. That window's root must hold a SwiftUI view. The app's own delegate, if it
    /// has one, launched before: a scene delegate asks it for the app's store (Xcode's Core Data template).
    public init(sceneDelegate: @escaping @MainActor () -> any UIWindowSceneDelegate, appDelegate: (@MainActor () -> any UIApplicationDelegate)? = nil) {
        self.init(window: {
            if let appDelegate { launch(appDelegate()) }
            let delegate = sceneDelegate()
            let scene = UIWindowScene()
            delegate.scene(scene, willConnectTo: UISceneSession(), options: UIScene.ConnectionOptions())
            connected.append(delegate)
            return (delegate, delegate.window ?? nil, scene)
        })
    }

    /// An app older than scenes: its delegate is told that it launched, and makes the window itself.
    public init(appDelegate: @escaping @MainActor () -> any UIApplicationDelegate) {
        self.init(window: {
            let delegate = appDelegate()
            launch(delegate)
            delegate.applicationDidBecomeActive(UIApplication.shared)
            return (delegate, delegate.window, UIWindowScene())
        })
    }

    /// The window an app's delegate made: what its root hosts.
    private init(window made: @escaping @MainActor () -> (delegate: Any, window: UIWindow?, scene: UIWindowScene)) {
        inputs = []
        outputs = []
        fillsScreen = true
        make = { _, _ in
            try MainActor.assumeIsolated {
                let (delegate, window, scene) = made()
                guard let window else { throw MotuAppError(description: "\(type(of: delegate)) made no window") }
                guard let controller = window.rootViewController, let root = controller as? any MotuViewHosting else {
                    throw MotuAppError(description: "\(type(of: delegate))'s window's root is \(window.rootViewController.map { "\(type(of: $0))" } ?? "none"), not a UIHostingController")
                }
                UIKitWindow.open(root: controller, scene: scene, window: window)
                return AnyView(UIKitPresenter(controller: controller, content: root.motuHostedView))
            }
        }
    }
}

/// The app's delegate and its scene's, in the environment of what the window shows where they are observable
/// (Apple's documentation: UIApplicationDelegateAdaptor). The scene is connected when it first has a window.
private final class AppDelegates {
    private lazy var delegates: [Any] = MainActor.assumeIsolated {
        [UIApplication.shared.delegate as Any?, UIKitWindow.connect() as Any?].compactMap { $0 }
    }

    func around(_ window: AnyView) -> AnyView {
        delegates.reduce(window) { view, delegate in
            if let object = delegate as? any (AnyObject & Observable) { return Self.observed(object, by: view) }
            if let object = delegate as? any ObservableObject { return Self.object(object, of: view) }
            return view
        }
    }

    private static func observed<T: AnyObject & Observable>(_ object: T, by view: AnyView) -> AnyView { AnyView(view.environment(object)) }
    private static func object(_ object: some ObservableObject, of view: AnyView) -> AnyView { AnyView(view.environmentObject(object)) }
}

/// The connected scene delegates, which own their windows (the scene's `delegate`, on iOS).
@MainActor private var connected: [any UIWindowSceneDelegate] = []
/// The app's delegate (UIApplication holds its own weakly).
@MainActor private var launched: (any UIApplicationDelegate)?

@MainActor private func launch(_ delegate: any UIApplicationDelegate) {
    UIApplication.shared.delegate = delegate
    launched = delegate
    _ = delegate.application(UIApplication.shared, willFinishLaunchingWithOptions: nil)
    _ = delegate.application(UIApplication.shared, didFinishLaunchingWithOptions: nil)
}

struct MotuAppError: Error, CustomStringConvertible {
    let description: String
}

/// What an app shows, read from the app itself. SwiftUI hosts an app's scenes and gives no API for
/// the view in a window, so its `body` is read as data: the scene (a `WindowGroup`, wrapped in the
/// modifiers the app put on it), then the window's content. That view is the one the app's own `body`
/// built, its state and environment included. (The engine evaluates that body, so the app's own state
/// objects are kept and a change to one updates the window: _HeadlessAppRoot.)
enum MotuApp {
    /// The app's delegate, if it declares one (`@UIApplicationDelegateAdaptor`), made and told the app
    /// launched before its body is read: apps set up there what their views use.
    @MainActor
    static func launch<A: App>(_ app: A) {
        for child in Mirror(reflecting: app).children { (child.value as? any _LaunchesApp)?._launch() }
    }

    static func windowContent(of scenes: some Scene) -> AnyView? {
        find(scenes, depth: 0)
    }

    private static func find(_ value: Any, depth: Int) -> AnyView? {
        guard depth < 24 else { return nil }
        if let window = value as? MotuWindow { return window.motuContent() }
        if let modified = value as? MotuModifiedScene { return find(modified.motuScene, depth: depth + 1).map(modified.motuApply) }
        for child in Mirror(reflecting: value).children {
            if let found = find(child.value, depth: depth + 1) { return found }
        }
        return nil
    }

    /// A window's content, of the type the window declares: kept as the view, or as the closure that
    /// makes it (SwiftUI makes a window's content lazily), at any depth of the window's storage.
    fileprivate static func content<Content: View>(in value: Any, as type: Content.Type, depth: Int = 0) -> AnyView? {
        guard depth < 8 else { return nil }
        if let view = value as? Content { return AnyView(view) }
        if let make = value as? () -> Content { return AnyView(make()) }
        for child in Mirror(reflecting: value).children {
            if let found = content(in: child.value, as: type, depth: depth + 1) { return found }
        }
        return nil
    }
}

/// A scene whose content `MotuApp` can read: inside the window's own type its content's type is known.
private protocol MotuWindow {
    func motuContent() -> AnyView?
}

/// A modifier on a scene that is one of views too (`.environment`, `.onChange`): what it does, it does to the
/// window's content.
private protocol MotuModifiedScene {
    var motuScene: Any { get }
    func motuApply(_ content: AnyView) -> AnyView
}

extension ModifiedContent: MotuModifiedScene {
    fileprivate var motuScene: Any { content }
    fileprivate func motuApply(_ view: AnyView) -> AnyView {
        guard content is any Scene, let modifier = modifier as? any ViewModifier else { return view }
        func applied(_ modifier: some ViewModifier) -> AnyView { AnyView(view.modifier(modifier)) }
        return applied(modifier)
    }
}

extension WindowGroup: MotuWindow {
    fileprivate func motuContent() -> AnyView? {
        for child in Mirror(reflecting: self).children {
            if let found = MotuApp.content(in: child.value, as: Content.self) { return found }
        }
        return nil
    }
}

/// A region's ROOT (a generated registry's `motuRoots`): the app's own arrangement, its places filled
/// with whatever the renderer placed in them.
public struct MotuRoot {
    public let places: [String]
    let make: (_ place: @escaping (String) -> AnyView) -> AnyView

    public init(places: [String], make: @escaping (_ place: @escaping (String) -> AnyView) -> AnyView) {
        self.places = places
        self.make = make
    }
}
