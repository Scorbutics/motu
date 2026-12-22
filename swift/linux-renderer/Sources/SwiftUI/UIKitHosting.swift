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
            // A label's horizontal hugging is low (UIKit's 251): it takes the width it is offered, its
            // text at the side its alignment says (capture 50465953533, LabProbes.UIKitProbe: the row
            // fills the probe's width). Its height is its text's.
            let alignment: TextAlignment = label.textAlignment == .center ? .center : label.textAlignment == .right ? .trailing : .leading
            Text(label.text ?? "")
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
            self = name.system ? Image(_uiImageSystemName: name.name) : Image(name.name)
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
    /// UIKit's semantic colours, as iOS resolves them in light mode (WIP: in dark mode too).
    static let semantic: [String: (UInt32, Double)] = [
        "tertiaryLabel": (0x3C3C43, 0.3), "quaternaryLabel": (0x3C3C43, 0.18), "placeholderText": (0x3C3C43, 0.3),
        "separator": (0x3C3C43, 0.29), "opaqueSeparator": (0xC6C6C8, 1), "link": (0x007AFF, 1),
        "systemFill": (0x787880, 0.2), "secondarySystemFill": (0x787880, 0.16),
        "tertiarySystemFill": (0x767680, 0.12), "quaternarySystemFill": (0x747480, 0.08),
        "systemBackground": (0xFFFFFF, 1), "secondarySystemBackground": (0xF2F2F7, 1), "tertiarySystemBackground": (0xFFFFFF, 1),
        "systemGroupedBackground": (0xF2F2F7, 1), "secondarySystemGroupedBackground": (0xFFFFFF, 1),
        "tertiarySystemGroupedBackground": (0xF2F2F7, 1),
        "systemGray2": (0xAEAEB2, 1), "systemGray3": (0xC7C7CC, 1), "systemGray4": (0xD1D1D6, 1),
        "systemGray5": (0xE5E5EA, 1), "systemGray6": (0xF2F2F7, 1),
    ]
    /// UIKit's system colours that SwiftUI names too (SwiftUI's `.red` is UIKit's `systemRed`).
    static let system: [String: Color] = [
        "systemRed": .red, "systemOrange": .orange, "systemYellow": .yellow, "systemGreen": .green,
        "systemMint": .mint, "systemTeal": .teal, "systemCyan": .cyan, "systemBlue": .blue,
        "systemIndigo": .indigo, "systemPurple": .purple, "systemPink": .pink, "systemBrown": .brown,
        "systemGray": .gray, "label": .primary, "secondaryLabel": .secondary, "tintColor": .accentColor,
    ]

    static func color(of uiColor: UIColor) -> Color {
        let values = uiColor._stubValues
        // withAlphaComponent(_:) replaces the alpha: of components, else of the colour named.
        let alpha = values.stored("UIColor.alpha") as? Double
        if let rgba = values.stored("UIColor.rgba") as? [Double], rgba.count == 4 {
            return Color(.sRGB, red: rgba[0], green: rgba[1], blue: rgba[2], opacity: alpha ?? rgba[3])
        }
        var color: Color
        if let name = values.stored("UIColor.named") as? String {
            color = Color(name, bundle: nil)
        } else if let name = values.stored("UIColor.system") as? String {
            if let c = fixed[name] { color = Color(.sRGB, red: c[0], green: c[1], blue: c[2], opacity: c[3]) }
            else if let (rgb, opacity) = semantic[name] {
                let part = { (shift: UInt32) in Double((rgb >> shift) & 0xFF) / 255 }
                color = Color(.sRGB, red: part(16), green: part(8), blue: part(0), opacity: opacity)
            } else { color = system[name] ?? .clear }
        } else {
            color = .clear
        }
        if let alpha { color = color.opacity(alpha) }
        return color
    }
}

extension UIColor {
    /// SwiftUI's bridge the other way (its interface: UIColor.init(_: Color)): the colour's components, as it
    /// resolves with no view around it (a colour of the scheme's, in the light one).
    public convenience init(_ color: Color) {
        let resolved = color.resolve(in: EnvironmentValues())
        // The engine gives them linear; UIKit's are sRGB's.
        func sRGB(_ linear: Float) -> CGFloat { CGFloat(linear <= 0.0031308 ? linear * 12.92 : 1.055 * pow(linear, 1 / 2.4) - 0.055) }
        self.init(red: sRGB(resolved.linearRed), green: sRGB(resolved.linearGreen), blue: sRGB(resolved.linearBlue), alpha: CGFloat(resolved.opacity))
    }
}
