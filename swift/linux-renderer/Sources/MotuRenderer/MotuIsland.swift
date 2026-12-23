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
            let app = app()
            MainActor.assumeIsolated { MotuApp.launch(app) }
            return AnyView(MotuAppWindow(app: _HeadlessInstalledApp(app)))
        }
    }

    /// An app of the UIKit life cycle, as it starts: its scene delegate is connected to a scene, as iOS
    /// does, and the window it makes is read. That window's root must hold a SwiftUI view.
    public init(sceneDelegate: @escaping @MainActor () -> any UIWindowSceneDelegate) {
        inputs = []
        outputs = []
        fillsScreen = true
        make = { _, _ in
            try MainActor.assumeIsolated {
                let delegate = sceneDelegate()
                let scene = UIWindowScene()
                delegate.scene(scene, willConnectTo: UISceneSession(), options: UIScene.ConnectionOptions())
                guard let window = delegate.window ?? nil else {
                    throw MotuAppError(description: "\(type(of: delegate)) made no window")
                }
                guard let root = window.rootViewController as? any MotuViewHosting else {
                    throw MotuAppError(description: "\(type(of: delegate))'s window's root is \(window.rootViewController.map { "\(type(of: $0))" } ?? "none"), not a UIHostingController")
                }
                connected.append(delegate)
                return root.motuHostedView
            }
        }
    }
}

/// The connected scene delegates, which own their windows (the scene's `delegate`, on iOS).
@MainActor private var connected: [any UIWindowSceneDelegate] = []

struct MotuAppError: Error, CustomStringConvertible {
    let description: String
}

/// The app's first window. Its `body` is read here, in a view that has the app's own state installed (its
/// `@StateObject`s, `@AppStorage`…): read again, and its window updated, when one of them changes.
struct MotuAppWindow<A: App>: View {
    let app: _HeadlessInstalledApp<A>

    var body: some View {
        if let content = MotuApp.windowContent(of: app.app) {
            content
        } else {
            let problem = "\(A.self)'s body has no window whose content is a view"
            let _ = Log.say("motu-linux: \(problem)")
            Text(verbatim: problem)
        }
    }
}

/// What an app shows, read from the app itself. SwiftUI hosts an app's scenes and gives no API for
/// the view in a window, so its `body` is read as data: the scene (a `WindowGroup`, wrapped in the
/// modifiers the app put on it), then the window's content. That view is the one the app's own `body`
/// built, its state and environment included.
enum MotuApp {
    /// The app's delegate, if it declares one (`@UIApplicationDelegateAdaptor`), made and told the app
    /// launched before its body is read: apps set up there what their views use.
    @MainActor
    static func launch<A: App>(_ app: A) {
        for child in Mirror(reflecting: app).children { (child.value as? any _LaunchesApp)?._launch() }
    }

    static func windowContent<A: App>(of app: A) -> AnyView? {
        find(app.body, depth: 0)
    }

    private static func find(_ value: Any, depth: Int) -> AnyView? {
        guard depth < 24 else { return nil }
        if let window = value as? MotuWindow { return window.motuContent() }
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
