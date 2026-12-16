import MotuProtocol
import SwiftUI

/// Reports one of the island's closures being called: its parameter name and the arguments.
public typealias MotuEmit = (_ name: String, _ args: [Any]) -> Void

/// One entry of a generated registry (motu-ios-registry): how to build the app's view from a seed.
public struct MotuIsland {
    public let inputs: [String]
    public let outputs: [String]
    /// The island is a whole app: drawn on the whole screen, safe areas included, as its window is.
    public let fillsScreen: Bool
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
            guard let content = MotuApp.windowContent(of: app()) else {
                throw MotuAppError(description: "\(A.self)'s body has no window whose content is a view")
            }
            return content
        }
    }
}

struct MotuAppError: Error, CustomStringConvertible {
    let description: String
}

/// What an app shows, read from the app itself. SwiftUI hosts an app's scenes and gives no API for
/// the view in a window, so its `body` is read as data: the scene (a `WindowGroup`, wrapped in the
/// modifiers the app put on it), then its `content`, down to the first value that is a view. That
/// view is the one the app's own `body` built, its state and environment included.
enum MotuApp {
    static func windowContent<A: App>(of app: A) -> AnyView? {
        find(app.body, depth: 0)
    }

    private static func find(_ value: Any, depth: Int) -> AnyView? {
        guard depth < 24 else { return nil }
        if depth > 0, let view = value as? any View, !(value is any Scene) {
            return AnyView(view)
        }
        // A window's content first: a scene also carries views that are not it (a title, commands).
        let children = Array(Mirror(reflecting: value).children)
        let ordered = children.filter { $0.label == "content" } + children.filter { $0.label != "content" }
        for child in ordered {
            if let found = find(child.value, depth: depth + 1) { return found }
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
