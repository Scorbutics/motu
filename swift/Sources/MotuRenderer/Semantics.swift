import MotuProtocol
import UIKit

/// The accessibility tree of a slot, as the lagoon reads a native island: one node per element
/// VoiceOver would stop on, with its text, its role, whether it acts, and its bounds in device pixels
/// relative to the slot. The same shape as the Android renderer's semantics (Semantics.kt).
@MainActor
enum Semantics {
    struct Node {
        let id: Int
        let text: String
        let role: String?
        let clickable: Bool
        let disabled: Bool
        let selected: Bool?
        let bounds: [Int]
        let element: NSObject

        var json: [String: Any] {
            var j: [String: Any] = ["id": id, "text": text, "role": role ?? NSNull(), "clickable": clickable,
                                    "disabled": disabled, "bounds": bounds]
            if let selected { j["selected"] = selected }
            return j
        }
    }

    /// The slot's own nodes, relative to it. In a screen: the nodes of the whole screen that lie in the
    /// slot's place (by their centre), so the host's own text (a title) is never read as the island's.
    static func read(_ slot: Slot) -> (text: String, size: [Int], nodes: [Node]) {
        let root = slot.container
        let scale = root.window?.screen.scale ?? UIScreen.main.scale
        let place = slot.frame
        let origin = root.convert(place.origin, to: nil)
        let area = CGRect(origin: origin, size: place.size)
        var nodes: [Node] = []
        for element in elements(of: root) {
            let frame = element.accessibilityFrame
            if slot.screen != nil, !area.contains(CGPoint(x: frame.midX, y: frame.midY)) { continue }
            let label = element.accessibilityLabel ?? ""
            let value = element.accessibilityValue ?? ""
            let text = [label, value].filter { !$0.isEmpty }.joined(separator: ", ")
            let traits = element.accessibilityTraits
            let f = frame.offsetBy(dx: -origin.x, dy: -origin.y)
            let bounds = [f.minX, f.minY, f.width, f.height].map { Int(($0 * scale).rounded()) }
            nodes.append(Node(
                id: nodes.count, text: text, role: role(traits),
                clickable: traits.contains(.button) || traits.contains(.link),
                disabled: traits.contains(.notEnabled),
                selected: traits.contains(.selected) ? true : (traits.contains(.button) ? false : nil),
                bounds: bounds, element: element))
        }
        let size = [Int((place.width * scale).rounded()), Int((place.height * scale).rounded())]
        return (nodes.map(\.text).filter { !$0.isEmpty }.joined(separator: "\n"), size, nodes)
    }

    /// The elements VoiceOver would visit, in its order: an element stops the walk; a container is
    /// entered (its `accessibilityElements`, or the indexed ones); a plain view, its subviews.
    static func elements(of root: NSObject) -> [NSObject] {
        var out: [NSObject] = []
        func walk(_ o: NSObject, _ depth: Int) {
            guard depth < 200 else { return }
            if let v = o as? UIView, v.isHidden || v.alpha == 0 { return }
            if o.isAccessibilityElement { out.append(o); return }
            if let list = o.accessibilityElements, !list.isEmpty {
                for e in list { if let e = e as? NSObject { walk(e, depth + 1) } }
                return
            }
            let n = o.accessibilityElementCount()
            if n != NSNotFound && n > 0 {
                for i in 0..<n { if let e = o.accessibilityElement(at: i) as? NSObject { walk(e, depth + 1) } }
                return
            }
            if let v = o as? UIView { for s in v.subviews { walk(s, depth + 1) } }
        }
        walk(root, 0)
        return out
    }

    private static func role(_ t: UIAccessibilityTraits) -> String? {
        if t.contains(.button) { return "button" }
        if t.contains(.link) { return "link" }
        if t.contains(.header) { return "heading" }
        if t.contains(.image) { return "image" }
        if t.contains(.adjustable) { return "adjustable" }
        if t.contains(.searchField) { return "search" }
        return nil
    }

    /// A tap, as VoiceOver's double tap: the element's own activation. By the node's index in the tree
    /// last answered, or by its text (exact first, then contained).
    static func tap(in slot: Slot, node: Int?, text: String?) throws {
        let nodes = slot.nodes.isEmpty ? read(slot).nodes : slot.nodes
        let target: Node?
        if let node {
            target = nodes.first { $0.id == node }
        } else if let text {
            target = nodes.first { $0.text == text } ?? nodes.first { $0.text.contains(text) }
        } else {
            throw Contradicted("a tap names a node or a text")
        }
        guard let target else {
            throw Contradicted("nothing to tap at \(node.map { "node \($0)" } ?? "'\(text ?? "")'") in \(slot.target); it shows: \(nodes.map(\.text).joined(separator: " | "))")
        }
        if target.disabled { throw Contradicted("'\(target.text)' is disabled") }
        guard target.element.accessibilityActivate() else {
            throw Contradicted("'\(target.text)' did not act when activated: it is not a control VoiceOver could use either")
        }
    }
}

/// What lies under the frame: the view and layer tree, as UIKit holds it.
@MainActor
enum Inspect {
    static func views(_ root: UIView, scale: CGFloat) -> [String: Any] {
        var budget = 3000
        func layer(_ l: CALayer, _ depth: Int) -> [String: Any] {
            budget -= 1
            var j: [String: Any] = ["class": String(describing: type(of: l)),
                                    "frame": [l.frame.minX, l.frame.minY, l.frame.width, l.frame.height].map { Double($0) }]
            if l.opacity != 1 { j["opacity"] = Double(l.opacity) }
            if l.isHidden { j["hidden"] = true }
            if l.masksToBounds { j["clips"] = true }
            if l.cornerRadius != 0 { j["cornerRadius"] = Double(l.cornerRadius) }
            if l.borderWidth != 0 { j["borderWidth"] = Double(l.borderWidth) }
            if l.shadowOpacity != 0 { j["shadowOpacity"] = Double(l.shadowOpacity) }
            if let c = l.backgroundColor { j["background"] = hex(c) }
            if l.transform.m11 != 1 || l.transform.m22 != 1 || l.transform.m41 != 0 || l.transform.m42 != 0 { j["transformed"] = true }
            if let v = l.delegate as? UIView { j["view"] = String(describing: type(of: v)) }
            let subs = (l.sublayers ?? []).prefix(budget > 0 && depth < 60 ? .max : 0)
            if !subs.isEmpty { j["children"] = subs.map { layer($0, depth + 1) } }
            return j
        }
        return layer(root.layer, 0)
    }

    private static func hex(_ c: CGColor) -> String {
        guard let rgb = c.converted(to: CGColorSpace(name: CGColorSpace.sRGB)!, intent: .defaultIntent, options: nil),
              let p = rgb.components, p.count >= 3 else { return "?" }
        let parts = p.prefix(4).map { String(format: "%02x", Int(($0 * 255).rounded())) }
        return "#" + parts.joined()
    }
}

/// The device the frames come from: recorded with every answer, so a frame says what produced it.
@MainActor
enum Environment {
    static func display(_ window: UIWindow?) -> [String: Any] {
        let b = window?.bounds ?? UIScreen.main.bounds
        return ["width": Double(b.width), "height": Double(b.height),
                "orientation": b.width > b.height ? "landscape" : "portrait",
                "density": Double(window?.screen.scale ?? UIScreen.main.scale)]
    }

    static func describe(_ window: UIWindow?) -> [String: Any] {
        let env = ProcessInfo.processInfo.environment
        let traits = window?.traitCollection ?? UITraitCollection.current
        return [
            "platform": "ios",
            "system": UIDevice.current.systemName + " " + UIDevice.current.systemVersion,
            "device": env["SIMULATOR_DEVICE_NAME"] ?? UIDevice.current.model,
            "model": env["SIMULATOR_MODEL_IDENTIFIER"] ?? "",
            "xcode": env["MOTU_XCODE"] ?? "",
            // The lab build draws the system UI font in an open one (swift/ios-lab-font).
            "font": env["MOTU_LAB_FONT"].map { ($0 as NSString).lastPathComponent } ?? "system",
            "contentSize": traits.preferredContentSizeCategory.rawValue,
            "style": traits.userInterfaceStyle == .dark ? "dark" : "light",
            "locale": Locale.current.identifier,
            "sizeClass": [traits.horizontalSizeClass == .compact ? "compact" : "regular",
                          traits.verticalSizeClass == .compact ? "compact" : "regular"],
            "simulator": env["SIMULATOR_UDID"] != nil,
            // What the status bar and the home indicator keep clear (top, leading, bottom, trailing):
            // a device the Linux renderer draws for takes its insets from here (Device, linux-renderer).
            "safeArea": window.map { [Double($0.safeAreaInsets.top), Double($0.safeAreaInsets.left), Double($0.safeAreaInsets.bottom), Double($0.safeAreaInsets.right)] } ?? [],
            "idiom": UIDevice.current.userInterfaceIdiom == .pad ? "pad" : "phone",
        ]
    }
}
