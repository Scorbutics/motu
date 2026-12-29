// UIKit views in SwiftUI, on Linux (docs/proposals/ios-apple-stubs.md, kind A): UIViewRepresentable and
// UIViewControllerRepresentable as SwiftUI declares them, over the generated UIKit stub. SwiftUI calls an
// app's makeUIView and updateUIView as iOS does; what the view draws:
// - the most used views, drawn by what they hold (step 5): a UILabel its text, a UIImageView its image,
//   a UIActivityIndicatorView a spinner, the text views as fields the keyboard edits (UIKitText.swift);
// - any other, a box of the size it asks for (sizeThatFits, its intrinsic size), else the size
//   proposed: its place in the layout is right;
// - what a view of the app's own draws in draw(_:), and the layers of any, over its background: recorded
//   and drawn in a Canvas (UIKitCanvas.swift).
import Foundation
@_spi(Headless) import OpenSwiftUI
@_spi(Headless) import OpenSwiftUICore
import UIKit

// MARK: - UIViewRepresentable

@MainActor @preconcurrency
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

@MainActor @preconcurrency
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

/// A controller whose SwiftUI view can be drawn without knowing its type (a window's root: MotuRenderer).
@MainActor
public protocol MotuViewHosting: AnyObject {
    var motuHostedView: AnyView { get }
}

/// A UIKit view controller that holds a SwiftUI view: the view is drawn where the controller is.
@preconcurrency @MainActor
public struct UIHostingControllerSizingOptions: OptionSet, Sendable {
    public let rawValue: Int
    public init(rawValue: Int) { self.rawValue = rawValue }
    public static let preferredContentSize = Self(rawValue: 1), intrinsicContentSize = Self(rawValue: 2)
}
open class UIHostingController<Content: View>: UIViewController, MotuViewHosting {
    public var rootView: Content
    public var motuHostedView: AnyView { AnyView(rootView) }
    /// Kept, and not applied: a hosted view keeps the whole safe area.
    public var safeAreaRegions: SafeAreaRegions = .all
    public var sizingOptions: UIHostingControllerSizingOptions = []
    @preconcurrency public init(rootView: Content) {
        self.rootView = rootView
        super.init()
    }
    public init?(coder: NSCoder, rootView: Content) { self.rootView = rootView; super.init(coder: coder) }
    public required init?(coder: NSCoder) { nil }
}

/// A framework's UIKit view that SwiftUI draws as its framework says (MapKit's map).
@MainActor
public protocol MotuDrawnView: UIView {
    var motuDrawn: AnyView { get }
}

extension UIImage {
    /// Whether it was made from something that can be drawn (UIKitImages).
    public var motuIsDrawable: Bool { UIKitImages.name(of: self) != nil }
}

// MARK: - The host

/// What a representable made, kept across updates (SwiftUI makes it once).
final class UIKitMade {
    var object: AnyObject?
    var coordinator: Any?
    /// How many times it was updated: the object stays the same one, and what it holds may not.
    var updates = 0
}

struct UIKitHost: View {
    let make: (EnvironmentValues) -> (AnyObject, Any)
    let update: (AnyObject, Any, EnvironmentValues) -> CGSize?
    @State private var made = UIKitMade()
    @State private var isShown = false
    @Environment(\.self) private var environment

    var body: some View {
        UIKitCanvas.start(environment)
        if made.object == nil {
            let (object, coordinator) = make(environment)
            made.object = object
            made.coordinator = coordinator
        }
        let object = made.object!
        // On the screen, a text view is in the window, and is updated once more: apps begin its editing there.
        if isShown { (object as? UIView)?._stubValues.set("UIView.window", UIApplication.shared.keyWindow) }
        let fits = update(object, made.coordinator as Any, environment)
        made.updates += 1
        let edits = object is UITextView || object is UITextField || object is UISearchBar
        return UIKitDrawn(object: object, fits: fits, updates: made.updates)
            .onAppear {
                if edits { isShown = true }
                guard let controller = object as? UIViewController else { return }
                tabs(of: controller, environment._headlessTabBar) { Self.appeared(controller, true) }
            }
            .onDisappear {
                guard let controller = object as? UIViewController else { return }
                tabs(of: controller, environment._headlessTabBar) { Self.appeared(controller, false) }
            }
    }

    /// A controller is told that it is on the screen, or no more, and those in it: apps begin there.
    private static func appeared(_ controller: UIViewController, _ isOn: Bool) {
        _ = controller.view
        if isOn { controller.viewWillAppear(false) } else { controller.viewWillDisappear(false) }
        for child in controller.children { appeared(child, isOn) }
        if isOn { controller.viewDidAppear(false) } else { controller.viewDidDisappear(false) }
    }

    /// What a controller says as it comes and goes, with the tab bar it is over: hidden there, SwiftUI's is.
    private func tabs(of controller: UIViewController, _ bar: _HeadlessTabBarHold?, _ say: () -> Void) {
        guard let bar else { return say() }
        let tabs = controller.tabBarController ?? {
            let made = UITabBarController()
            made._stubValues.set("UITabBarController.tabBar", UITabBar())
            controller._stubValues.set("UIViewController.tabBarController", made as UITabBarController?)
            return made
        }()
        tabs.tabBar.isHidden = bar.isHidden
        say()
        bar.isHidden = tabs.tabBar.isHidden
    }
}

/// A UIKit view as drawn: the most used ones by what they hold, any other as a box.
struct UIKitDrawn: View {
    let object: AnyObject
    let fits: CGSize?
    let updates: Int

    var body: some View {
        if let label = object as? UILabel {
            // A label's horizontal hugging is low (UIKit's 251): it takes the width it is offered, its
            // text at the side its alignment says (capture 50465953533, LabProbes.UIKitProbe: the row
            // fills the probe's width). Its height is its text's.
            let alignment: TextAlignment = label.textAlignment == .center ? .center : label.textAlignment == .right ? .trailing : .leading
            Text(label.text ?? "")
                .font((label._stubValues.stored("UILabel.font") as? UIFont).map { UIKitCanvas.font($0.motuFace) })
                .foregroundStyle((label._stubValues.stored("UILabel.textColor") as? UIColor).map { AnyShapeStyle(Color(uiColor: $0)) } ?? AnyShapeStyle(.foreground))
                .lineLimit(label.numberOfLines == 0 ? nil : label.numberOfLines)
                .multilineTextAlignment(alignment)
                .frame(maxWidth: fits?.width ?? .infinity, maxHeight: fits?.height,
                       alignment: alignment == .center ? .center : alignment == .trailing ? .trailing : .leading)
                // One accessibility element, bounded by the label's whole frame as iOS bounds a UIKit view
                // (capture 50498880821: 323⅔ points wide, its text far less). The engine bounds an element by
                // the shapes of the views it stands for: the label's frame is its shape.
                .contentShape(.accessibility, Rectangle())
                .accessibilityElement(children: .combine)
        } else if let image = object as? UIImageView, let name = UIKitImages.name(of: image.image) {
            // A symbol image is a template: UIImageView draws it in its tint colour (the probe's star is
            // the accent blue); a named image keeps its own colours.
            (name.system ? Image(systemName: name.name) : Image(name.name))
                .resizable()
                .aspectRatio(contentMode: image.contentMode == .scaleAspectFill ? .fill : .fit)
                .foregroundStyle(name.system ? AnyShapeStyle(.tint) : AnyShapeStyle(.primary))
                .frame(width: fits?.width, height: fits?.height)
                // A UIImageView is not an accessibility element, UIKit's default (capture
                // 50498880821: the probe's star has no element on iOS).
                .accessibilityHidden(true)
        } else if let spinner = object as? UIActivityIndicatorView {
            if spinner.isAnimating || !spinner.hidesWhenStopped {
                // UIKit labels a spinning indicator "In progress" (capture 50498880821: "In progress, 1").
                ProgressView().accessibilityLabel(Text("In progress"))
            } else {
                Color.clear.frame(width: 20, height: 20)
            }
        } else if let view = object as? any MotuDrawnView {
            let _ = updates
            view.motuDrawn.frame(minWidth: 0, maxWidth: fits?.width ?? .infinity, minHeight: 0, maxHeight: fits?.height ?? .infinity)
        } else if let picker = object as? UIDatePicker {
            UIKitDatePicker(picker: picker, updates: updates).frame(width: fits?.width, height: fits?.height)
        } else if let bar = object as? UISearchBar {
            UIKitSearchBar(bar: bar, updates: updates).frame(width: fits?.width)
        } else if let field = object as? UITextField {
            UIKitTextField(field: field, updates: updates).frame(width: fits?.width, height: fits?.height)
        } else if let view = object as? UITextView {
            UIKitTextView(view: view, updates: updates).frame(width: fits?.width, height: fits?.height)
        } else if let view = object as? UIView ?? (object as? UIViewController)?.view, UIKitTree.draws(view) {
            // The size it asks for, else the size proposed, as any other view below.
            let own = view.intrinsicContentSize
            UIKitTree(view: view, updates: updates)
                .frame(minWidth: 0, maxWidth: fits?.width ?? (own.width > 0 ? own.width : .infinity), minHeight: 0, maxHeight: fits?.height ?? (own.height > 0 ? own.height : .infinity), alignment: .topLeading)
        } else if let fits {
            Color.clear.frame(width: fits.width, height: fits.height)
        } else if let view = object as? UIView, view.intrinsicContentSize.width > 0, view.intrinsicContentSize.height > 0 {
            Color.clear.frame(width: view.intrinsicContentSize.width, height: view.intrinsicContentSize.height)
        } else {
            Color.clear.frame(maxWidth: .infinity, maxHeight: .infinity)
        }
    }
}

/// A UIKit view drawn by what it holds: its background, what it and its layers draw, the SwiftUI view a
/// hosting controller put in it, its subviews where their frames or constraints place them. A scroll view
/// shows its content at its offset; a finger does not move it.
struct UIKitTree: View {
    let view: UIView
    let updates: Int

    static func draws(_ view: UIView) -> Bool {
        view.backgroundColor != nil || view.motuController is any MotuViewHosting || !view.subviews.isEmpty || UIKitCanvas.draws(view)
    }

    var body: some View {
        // Laid out by itself in the size it is given, when it is of the app's own class or its constraints place
        // what is in it.
        if UIKitCanvas.draws(view) || view.subviews.contains(where: { $0._stubValues.stored("layoutRules") != nil || UIKitCanvas.draws($0) || Self.resizes($0) }) {
            GeometryReader { geometry in tree(laidOutIn: geometry.size) }
        } else {
            tree(laidOutIn: nil)
        }
    }

    /// Whether a view's size follows its superview's (its autoresizing mask).
    private static func resizes(_ view: UIView) -> Bool {
        view.autoresizingMask.contains(.flexibleWidth) || view.autoresizingMask.contains(.flexibleHeight)
    }

    private func tree(laidOutIn size: CGSize?) -> some View {
        if let size, size.width > 0, size.height > 0 {
            let old = view.frame.size
            if old != size {
                view.frame = CGRect(origin: view.frame.origin, size: size)
                for child in view.subviews where Self.resizes(child) {
                    if child.autoresizingMask.contains(.flexibleWidth) { child.frame.size.width += size.width - old.width }
                    if child.autoresizingMask.contains(.flexibleHeight) { child.frame.size.height += size.height - old.height }
                }
            }
            UIKitLayout.layOut(view)
        }
        let offset = (view as? UIScrollView)?.contentOffset ?? .zero
        let clips = view.clipsToBounds || view is UIScrollView
        return ZStack(alignment: .topLeading) {
            view.backgroundColor.map { Color(uiColor: $0) } ?? Color.clear
            if size != nil, UIKitCanvas.draws(view) { UIKitCanvas(view: view, updates: updates) }
            if let hosted = (view.motuController as? any MotuViewHosting)?.motuHostedView { hosted }
            ForEach(Array(view.subviews.enumerated()), id: \.offset) { _, child in
                if !child.isHidden, child.frame.width > 0, child.frame.height > 0 {
                    UIKitDrawn(object: child, fits: child.frame.size, updates: updates)
                        .frame(width: child.frame.width, height: child.frame.height)
                        .offset(x: child.frame.minX - offset.x, y: child.frame.minY - offset.y)
                }
            }
        }
        .clipShape(Rectangle().inset(by: clips ? 0 : -10000))
        .opacity(Double(view.alpha))
    }
}

/// The name a UIImage was made from (UIKit's Behaviour keeps it): drawn as SwiftUI's Image of that name.
enum UIKitImages {
    static func name(of image: UIImage?) -> (name: String, system: Bool)? {
        guard let image else { return nil }
        if let name = image._stubValues.stored("UIImage.systemName") as? String, !name.isEmpty { return (name, true) }
        if let name = image._stubValues.stored("UIImage.named") as? String, !name.isEmpty { return (name, false) }
        return nil
    }
}

// SwiftUI's own bridges from UIKit values (its interface: Image.init(uiImage:), Color.init(uiColor:) and
// the disfavoured Color.init(_: UIColor)): drawn from what the stub value was made from.
extension Image {
    public init(uiImage: UIImage) {
        if let name = UIKitImages.name(of: uiImage) {
            // A symbol UIImage is labelled as UIKit labels it: its description in lowercase.
            // One made from data is kept in a file (Behaviour.swift): its path is no name to read.
            self = name.system ? Image(_uiImageSystemName: name.name)
                : name.name.hasPrefix("/") ? Image(name.name, bundle: nil, label: Text(verbatim: "")) : Image(name.name)
        } else {
            // Made from data or a CGImage, which the stub does not hold: nothing to draw.
            self = Image(decorative: "")
        }
    }
}

extension Color {
    public init(uiColor: UIColor) { self = UIKitColors.color(of: uiColor) }
    @_disfavoredOverload public init(_ color: UIColor) { self.init(uiColor: color) }
}

/// A stub UIColor as SwiftUI's Color: its components, its catalog colour, or the system colour it names.
enum UIKitColors {
    /// UIKit's fixed colours, as UIColor's documentation gives their components.
    static let fixed: [String: [Double]] = [
        "black": [0, 0, 0, 1], "darkGray": [1.0 / 3, 1.0 / 3, 1.0 / 3, 1], "lightGray": [2.0 / 3, 2.0 / 3, 2.0 / 3, 1],
        "white": [1, 1, 1, 1], "gray": [0.5, 0.5, 0.5, 1], "red": [1, 0, 0, 1], "green": [0, 1, 0, 1],
        "blue": [0, 0, 1, 1], "cyan": [0, 1, 1, 1], "yellow": [1, 1, 0, 1], "magenta": [1, 0, 1, 1],
        "orange": [1, 0.5, 0, 1], "purple": [0.5, 0, 0.5, 1], "brown": [0.6, 0.4, 0.2, 1], "clear": [0, 0, 0, 0],
    ]
    static func color(of uiColor: UIColor) -> Color {
        let values = uiColor._stubValues
        // withAlphaComponent(_:) replaces the alpha: of components, else of the colour named.
        let alpha = values.stored("UIColor.alpha") as? Double
        if let rgba = values.stored("UIColor.rgba") as? [Double], rgba.count == 4 {
            return Color(.sRGB, red: rgba[0], green: rgba[1], blue: rgba[2], opacity: alpha ?? rgba[3])
        }
        var color: Color
        if let provider = values.stored("UIColor.dynamic") as? (UITraitCollection) -> UIColor {
            // Asked now for both, as UIKit asks each time it draws.
            color = Color(
                _light: self.color(of: provider(UITraitCollection(userInterfaceStyle: .light))),
                dark: self.color(of: provider(UITraitCollection(userInterfaceStyle: .dark)))
            )
        } else if let name = values.stored("UIColor.named") as? String {
            color = Color(name, bundle: nil)
        } else if let name = values.stored("UIColor.system") as? String {
            if let c = fixed[name] { color = Color(.sRGB, red: c[0], green: c[1], blue: c[2], opacity: c[3]) }
            // The engine's own, by UIKit's name for it (SwiftUI's `.red` is UIKit's `systemRed`).
            else { color = name == "tintColor" ? .accentColor : Color(_headlessSystem: name) ?? Color(platformSystemName: name) ?? .clear }
        } else {
            color = .clear
        }
        if let alpha { color = color.opacity(alpha) }
        return color
    }
}

// The names Xcode generates for an asset catalog, as UIKit takes them.
extension UIColor {
    /// A SwiftUI colour's components, as it is in the light.
    public convenience init(_ color: Color) {
        let c = color.resolve(in: EnvironmentValues())
        self.init(red: CGFloat(c.red), green: CGFloat(c.green), blue: CGFloat(c.blue), alpha: CGFloat(c.opacity))
    }
    public convenience init(resource: ColorResource) { self.init(named: resource._name, in: resource._bundle, compatibleWith: nil)! }
}
extension UIImage {
    public convenience init(resource: ImageResource) { self.init(named: resource._name, in: resource._bundle, compatibleWith: nil)! }
}

// MARK: - Attributes

extension AttributeScopes {
    public typealias SwiftUIAttributes = OpenSwiftUIAttributes
    public var swiftUI: SwiftUIAttributes.Type { SwiftUIAttributes.self }
}

extension AttributeContainer {
    /// UIKit's attributes as SwiftUI's: the colours, the lines and the spacing (a font of UIKit's is not).
    public init(_ dictionary: [NSAttributedString.Key: Any]) {
        self.init()
        if let color = dictionary[.foregroundColor] as? UIColor { self[AttributeScopes.OpenSwiftUIAttributes.ForegroundColorAttribute.self] = Color(uiColor: color) }
        if let color = dictionary[.backgroundColor] as? UIColor { self[AttributeScopes.OpenSwiftUIAttributes.BackgroundColorAttribute.self] = Color(uiColor: color) }
        if dictionary[.underlineStyle] != nil { self[AttributeScopes.OpenSwiftUIAttributes.UnderlineStyleAttribute.self] = .single }
        if dictionary[.strikethroughStyle] != nil { self[AttributeScopes.OpenSwiftUIAttributes.StrikethroughStyleAttribute.self] = .single }
        if let kern = dictionary[.kern] as? CGFloat { self[AttributeScopes.OpenSwiftUIAttributes.KerningAttribute.self] = kern }
    }
}
