import Foundation
@_spi(Headless) import OpenSwiftUI

/// The accessibility tree of a slot, as the lagoon reads a native island: one node per element
/// VoiceOver would stop on, with its text, its role, whether it acts, and its bounds in device pixels
/// relative to the slot. The same shape and the same reading of traits as the iOS renderer's
/// (../../../Sources/MotuRenderer/Semantics.swift); the elements are OpenSwiftUI's own
/// (`_HeadlessRenderer.accessibilityNodes()`). In a screen, only the nodes whose centre lies in the
/// slot's place, so the host's own text (a title) is never read as the island's.
enum Semantics {
    struct Node {
        let id: Int
        /// The node's id in the engine's tree: what its action is performed on.
        let engineID: Int
        let text: String
        let role: String?
        let clickable: Bool
        let disabled: Bool
        let selected: Bool?
        let bounds: [Int]
        /// A field, which text can be typed into.
        var editable = false
        /// A switch: its middle is beside what a finger moves.
        var isToggle = false

        var json: [String: Any] {
            var j: [String: Any] = ["id": id, "text": text, "role": role ?? NSNull(), "clickable": clickable,
                                    "disabled": disabled, "bounds": bounds]
            if let selected { j["selected"] = selected }
            if editable { j["editable"] = true }
            return j
        }
    }

    static func read(_ tree: [_HeadlessAccessibilityNode], in place: CGRect, screen: Bool) -> (text: String, size: [Int], nodes: [Node]) {
        // A page may place a view nowhere (an animation of its own that divides by nothing): it is then at 0.
        let px = { (v: CGFloat) in Int(exactly: (v * Device.scale).rounded()) ?? 0 }
        var nodes: [Node] = []
        // An element is a node with something to say or do; one whose children are the elements is a
        // container, which VoiceOver enters.
        for element in tree where element.children.isEmpty || element.label != nil || element.actionable {
            guard let f = element.frame else { continue }
            let r = CGRect(x: f[0], y: f[1], width: f[2], height: f[3])
            if screen, !place.contains(CGPoint(x: r.midX, y: r.midY)) { continue }
            let text = [element.label ?? "", element.value ?? ""].filter { !$0.isEmpty }.joined(separator: ", ")
            let traits = Set(element.traits)
            nodes.append(Node(
                id: nodes.count, engineID: element.id, text: text, role: role(traits),
                clickable: traits.contains("button") || traits.contains("link"),
                disabled: traits.contains("notEnabled"),
                selected: traits.contains("selected") ? true : (traits.contains("button") ? false : nil),
                bounds: [px(r.minX - place.minX), px(r.minY - place.minY), px(r.width), px(r.height)],
                editable: element.editable ?? false,
                isToggle: traits.contains("toggle")
            ))
        }
        let text = nodes.map(\.text).filter { !$0.isEmpty }.joined(separator: "\n")
        return (text, [px(place.width), px(place.height)], nodes)
    }

    private static func role(_ t: Set<String>) -> String? {
        if t.contains("button") { return "button" }
        if t.contains("link") { return "link" }
        if t.contains("searchField") { return "search" }
        if t.contains("header") { return "heading" }
        if t.contains("image") { return "image" }
        if t.contains("adjustable") { return "adjustable" }
        return nil
    }
}
