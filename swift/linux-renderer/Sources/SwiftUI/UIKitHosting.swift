// UIKit views in SwiftUI, on Linux (docs/proposals/ios-apple-stubs.md, kind A): UIViewRepresentable and
// UIViewControllerRepresentable as SwiftUI declares them, over the generated UIKit stub. SwiftUI calls an
// app's makeUIView and updateUIView as iOS does; what the view draws:
// - the most used views, drawn by what they hold (step 5): a UILabel its text, a UIImageView its image,
//   a UIActivityIndicatorView a spinner;
// - any other, a box of the size it asks for (sizeThatFits, its intrinsic size), else the size
//   proposed: its place in the layout is right, its content is not drawn.
import Foundation
import OpenSwiftUI
import UIKit

// MARK: - UIViewRepresentable

@MainActor
public protocol UIViewRepresentable: View {
    associatedtype UIViewType: UIView
    associatedtype Coordinator = Void
    typealias Context = UIViewRepresentableContext<Self>

    func makeUIView(context: Context) -> UIViewType
    func updateUIView(_ uiView: UIViewType, context: Context)
    static func dismantleUIView(_ uiView: UIViewType, coordinator: Coordinator)
    func makeCoordinator() -> Coordinator
    @available(iOS 16.0, *)
    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UIViewType, context: Context) -> CGSize?
}

extension UIViewRepresentable {
    public static func dismantleUIView(_ uiView: UIViewType, coordinator: Coordinator) {}
    public func sizeThatFits(_ proposal: ProposedViewSize, uiView: UIViewType, context: Context) -> CGSize? { nil }
}

extension UIViewRepresentable where Coordinator == Void {
    public func makeCoordinator() {}
}

extension UIViewRepresentable {
    public var body: some View { UIKitHost(make: { context in
        let coordinator = makeCoordinator()
        let ctx = Context(coordinator: coordinator, environment: context)
        let view = makeUIView(context: ctx)
        return (view, coordinator)
    }, update: { view, coordinator, environment in
        let ctx = Context(coordinator: coordinator as! Coordinator, environment: environment)
        updateUIView(view as! UIViewType, context: ctx)
        return sizeThatFits(.unspecified, uiView: view as! UIViewType, context: ctx)
    }) }
}

@MainActor
public struct UIViewRepresentableContext<Representable: UIViewRepresentable> {
    public let coordinator: Representable.Coordinator
    public var transaction = Transaction()
    public var environment: EnvironmentValues
}

// MARK: - UIViewControllerRepresentable

@MainActor
public protocol UIViewControllerRepresentable: View {
    associatedtype UIViewControllerType: UIViewController
    associatedtype Coordinator = Void
    typealias Context = UIViewControllerRepresentableContext<Self>

    func makeUIViewController(context: Context) -> UIViewControllerType
    func updateUIViewController(_ uiViewController: UIViewControllerType, context: Context)
    static func dismantleUIViewController(_ uiViewController: UIViewControllerType, coordinator: Coordinator)
    func makeCoordinator() -> Coordinator
}

extension UIViewControllerRepresentable {
    public static func dismantleUIViewController(_ uiViewController: UIViewControllerType, coordinator: Coordinator) {}
}

extension UIViewControllerRepresentable where Coordinator == Void {
    public func makeCoordinator() {}
}

extension UIViewControllerRepresentable {
    public var body: some View { UIKitHost(make: { context in
        let coordinator = makeCoordinator()
        let controller = makeUIViewController(context: Context(coordinator: coordinator, environment: context))
        return (controller, coordinator)
    }, update: { controller, coordinator, environment in
        updateUIViewController(controller as! UIViewControllerType, context: Context(coordinator: coordinator as! Coordinator, environment: environment))
        return nil
    }) }
}

@MainActor
public struct UIViewControllerRepresentableContext<Representable: UIViewControllerRepresentable> {
    public let coordinator: Representable.Coordinator
    public var transaction = Transaction()
    public var environment: EnvironmentValues
}

// MARK: - UIHostingController

/// A UIKit view controller that holds a SwiftUI view: the view is drawn where the controller is.
@MainActor
open class UIHostingController<Content: View>: UIViewController {
    public var rootView: Content
    public init(rootView: Content) {
        self.rootView = rootView
        super.init()
    }
    public required init?(coder: NSCoder) { nil }
}

// MARK: - The host

/// What a representable made, kept across updates (SwiftUI makes it once).
final class UIKitMade {
    var object: AnyObject?
    var coordinator: Any?
}

struct UIKitHost: View {
    let make: (EnvironmentValues) -> (AnyObject, Any)
    let update: (AnyObject, Any, EnvironmentValues) -> CGSize?
    @State private var made = UIKitMade()
    @Environment(\.self) private var environment

    var body: some View {
        if made.object == nil {
            let (object, coordinator) = make(environment)
            made.object = object
            made.coordinator = coordinator
        }
        let object = made.object!
        let fits = update(object, made.coordinator as Any, environment)
        return UIKitDrawn(object: object, fits: fits)
    }
}

/// A UIKit view as drawn: the most used ones by what they hold, any other as a box.
struct UIKitDrawn: View {
    let object: AnyObject
    let fits: CGSize?

    var body: some View {
        if let label = object as? UILabel {
            Text(label.text ?? "")
                .lineLimit(label.numberOfLines == 0 ? nil : label.numberOfLines)
                .multilineTextAlignment(label.textAlignment == .center ? .center : label.textAlignment == .right ? .trailing : .leading)
                .frame(maxWidth: fits?.width, maxHeight: fits?.height)
        } else if let image = object as? UIImageView, let name = UIKitImages.name(of: image.image) {
            (name.system ? Image(systemName: name.name) : Image(name.name))
                .resizable()
                .aspectRatio(contentMode: image.contentMode == .scaleAspectFill ? .fill : .fit)
                .frame(width: fits?.width, height: fits?.height)
        } else if let spinner = object as? UIActivityIndicatorView {
            if spinner.isAnimating || !spinner.hidesWhenStopped {
                ProgressView()
            } else {
                Color.clear.frame(width: 20, height: 20)
            }
        } else if let fits {
            Color.clear.frame(width: fits.width, height: fits.height)
        } else if let view = object as? UIView, view.intrinsicContentSize.width > 0, view.intrinsicContentSize.height > 0 {
            Color.clear.frame(width: view.intrinsicContentSize.width, height: view.intrinsicContentSize.height)
        } else {
            Color.clear.frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

/// The name a UIImage was made from (UIKit's Behaviour keeps it): drawn as SwiftUI's Image of that name.
enum UIKitImages {
    static func name(of image: UIImage?) -> (name: String, system: Bool)? {
        guard let image else { return nil }
        if let name = image._stubValues.get("UIImage.systemName", "UIKit.UIImage.systemName") as String?, !name.isEmpty { return (name, true) }
        if let name = image._stubValues.get("UIImage.named", "UIKit.UIImage.named") as String?, !name.isEmpty { return (name, false) }
        return nil
    }
}
