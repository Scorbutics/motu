import AppleStubs
import Foundation
import MotuProtocol
@_spi(Headless) import OpenSwiftUI

// What every renderer does the same way, on Linux (Renderer, answering over a socket) and in a browser
// (Browser/BrowserLagoon, answering the page that loaded it): the app started, a node tapped, the finger.

/// The app on the phone (NRP `app`).
enum Phone {
    static let appSlot = "app"

    /// The island an app screen launches: the one it names, which must be a whole app; or, named by none,
    /// the host's only whole app.
    static func app(named: String?, in registry: [String: MotuIsland]) throws -> (target: String, island: MotuIsland) {
        let apps = registry.filter { $0.value.fillsScreen }.keys.sorted()
        if let named, !named.isEmpty, named != "launcher" {
            guard let island = registry[named] else {
                throw Contradicted("no island '\(named)' in the lagoon host's registry (its whole apps: \(apps.joined(separator: ", ")))")
            }
            guard island.fillsScreen else {
                throw Contradicted("'\(named)' is an island, not a whole app: an app screen launches one of \(apps.joined(separator: ", "))")
            }
            return (named, island)
        }
        guard apps.count == 1, let only = apps.first, let island = registry[only] else {
            throw Contradicted(apps.isEmpty
                ? "the lagoon host has no whole app (an island made with MotuIsland(app:)) to launch"
                : "the lagoon host has \(apps.count) apps: the screen names one (nativeApp activity): \(apps.joined(separator: ", "))")
        }
        return (only, island)
    }

    /// A launch is a fresh install: the device's knobs back to its own, nothing witnessed yet, no view pushed,
    /// no field edited.
    static func reset() {
        Knobs.reset()
        _ = Witnesses.take()
        MainActor.assumeIsolated {
            _HeadlessNavigation.reset()
            Keyboard.attach()
        }
    }

    /// What a launch asks the app to start in (`state`), as its host makes it; nil: a fresh install.
    static func start(_ msg: Nrp.Message, of target: String, _ island: MotuIsland) throws -> (@MainActor () -> Void)? {
        guard let name = msg["state"] as? String, !name.isEmpty else { return nil }
        guard let state = island.states[name] else {
            throw Contradicted("'\(target)' has no starting state '\(name)' (its host makes: \(island.states.isEmpty ? "none" : island.states.keys.sorted().joined(separator: ", ")))")
        }
        return state
    }

    /// The app's view, the app launched and its data filled by `start`. It reads the device's size classes (a
    /// sheet is a page on a phone, a card on an iPad).
    static func view(of island: MotuIsland, from start: (@MainActor () -> Void)?, _ emit: @escaping MotuEmit) throws -> AnyView {
        let app = try island.make(Seed([:]), emit)
        if let start { MainActor.assumeIsolated { start() } }
        return AnyView(app
            .environment(\.horizontalSizeClass, Device.sizeClasses.0)
            .environment(\.verticalSizeClass, Device.sizeClasses.1))
    }

    /// `reply` as the app's state: which app it is, and what happened.
    static func state(of target: String, in reply: Nrp.Message) -> Nrp.Message {
        var out = reply
        out["slot"] = appSlot
        out["activity"] = target
        out["title"] = String(target.split(separator: ".").first ?? Substring(target))
        out["stack"] = [target]
        if out["happened"] == nil { out["happened"] = [[String: Any]]() }
        return out
    }

    /// What the app asked its device's services since the last answer, and the knobs they answered by
    /// (Android's `happened` device events and `device`): the What-happened panel's lines.
    static func services(in out: inout Nrp.Message) {
        let happened = Witnesses.take()
        if !happened.isEmpty { out["happened"] = happened }
        let knobs = Knobs.state
        if !knobs.isEmpty { out["device"] = knobs }
    }
}

extension _HeadlessRenderer {
    /// A renderer that builds its accessibility tree: what the lagoon reads, and what a tap acts on. The whole
    /// screen, safe areas included, or the device's width and the height the view asks for.
    /// `touches`: the finger reaches the view's gestures (the app on the phone screen, used live).
    static func onDevice(_ view: AnyView, fillsScreen: Bool, touches: Bool = false) -> _HeadlessRenderer {
        let renderer = _HeadlessRenderer(
            rootView: onPhone(view), width: Device.width, height: fillsScreen ? Device.height : nil,
            scale: Device.scale, safeArea: fillsScreen ? Device.safeArea : EdgeInsets(), touches: touches
        )
        renderer.enableAccessibility()
        return renderer
    }

    /// Renders until two passes draw the same thing, as `encoded` says it (a state set while drawing, as a
    /// navigation title, takes a pass to show): five at most. An app's animation that never ends draws something else at each
    /// pass: `app` stops where it is after the pass that has been through ten seconds of it.
    func settle<Encoded: Equatable>(app: Bool = false, _ encoded: (_HeadlessSnapshot) -> Encoded) -> _HeadlessSnapshot {
        var last = render(), was = encoded(last)
        for _ in 0 ..< 4 {
            if app, isEndless { return last }
            let next = render(), now = encoded(next)
            if now == was { return next }
            (last, was) = (next, now)
        }
        return last
    }

    /// A tap, as VoiceOver's double tap: the node's own action. By the node's index in the tree last
    /// answered, or by its text (exact first, then contained). `touches`: the finger reaches the view's gestures.
    static func tap(_ msg: Nrp.Message, among nodes: [Semantics.Node], of target: String, on renderer: _HeadlessRenderer?, touches: Bool = false) throws {
        // `@x,y`: a finger at that point, for a control whose words say too little.
        if msg["node"] == nil, let text = msg["text"] as? String, let point = point(named: text) {
            guard let renderer else { throw Contradicted("\(target) is not drawn yet") }
            guard renderer.press(at: point) else { throw Contradicted("nothing takes a touch at \(text)") }
            return
        }
        let (node, renderer) = try find(msg["node"] as? Int, msg["text"] as? String, "tap", among: nodes, of: target, on: renderer)
        // On an app's screen a button is touched at its middle, as XCTest's `tap()` does: a gesture in its label goes before
        // it (WaterMe's plants). A toggle is not: there the middle is beside the switch.
        if touches, node.role == "button", !node.isToggle, renderer.press(node) { return }
        if renderer.performAccessibilityAction(on: node.engineID) { return }
        // An element with no action of its own: VoiceOver touches the screen at its middle, which an app
        // that takes the finger has gestures for (a row with `onTapGesture`).
        guard touches, node.bounds.count == 4 else {
            throw Contradicted("'\(node.text)' did not act when activated: it is not a control VoiceOver could use either")
        }
        guard renderer.press(node) else { throw Contradicted("'\(node.text)' has no action, and nothing takes a touch at its middle") }
    }

    /// A finger on an element's middle, where that is on the screen; whether anything took it.
    private func press(_ node: Semantics.Node) -> Bool {
        guard node.bounds.count == 4 else { return false }
        let b = node.bounds.map { CGFloat($0) / Device.scale }
        let middle = CGPoint(x: b[0] + b[2] / 2, y: b[1] + b[3] / 2)
        return CGRect(x: 0, y: 0, width: Device.width, height: Device.height).contains(middle) && press(at: middle)
    }

    private func press(at point: CGPoint) -> Bool {
        let taken = touch(.began, id: 0, at: point)
        _ = renderFrame(after: 0.05)
        touch(.ended, id: 0, at: point)
        return taken
    }

    private static func point(named text: String) -> CGPoint? {
        let parts = text.dropFirst().split(separator: ",").compactMap { Double($0) }
        return text.hasPrefix("@") && parts.count == 2 ? CGPoint(x: parts[0], y: parts[1]) : nil
    }

    /// The node a message names, by its index or by its text, and the renderer it is drawn by.
    static func find(_ id: Int?, _ text: String?, _ what: String, among nodes: [Semantics.Node], of target: String, on renderer: _HeadlessRenderer?) throws -> (Semantics.Node, _HeadlessRenderer) {
        guard id != nil || text != nil else { throw Contradicted("a \(what == "tap" ? "tap" : "text") names a node or a text") }
        let node = id.map { id in nodes.first { $0.id == id } }
            ?? text.flatMap { text in nodes.first { $0.text == text } ?? nodes.first { $0.text.contains(text) } }
        guard let node else {
            throw Contradicted("nothing to \(what) at \(id.map { "node \($0)" } ?? "'\(text ?? "")'") in \(target); it shows: \(nodes.map(\.text).joined(separator: " | "))")
        }
        if node.disabled { throw Contradicted("'\(node.text)' is disabled") }
        guard let renderer else { throw Contradicted("\(target) is not drawn yet") }
        return (node, renderer)
    }

    /// One phase of the finger as touches: `down` and `up` (and `cancel`) carry the finger, `move` every finger
    /// that moved (`pointers`). Device pixels on the page, points in the view, which is `offset` down its frame.
    func touch(_ msg: Nrp.Message, offset: CGFloat = 0, time: Double? = nil) {
        let phase: TouchPhase
        var fingers: [[String: Any]] = [msg]
        switch msg["phase"] as? String {
        case "down": phase = .began
        case "move":
            phase = .moved
            fingers = msg["pointers"] as? [[String: Any]] ?? [msg]
        case "up": phase = .ended
        case "cancel": phase = .cancelled
        case "scroll": return wheel(msg, at: Self.point(msg, offset))
        default: return
        }
        for finger in fingers { touch(phase, id: finger["id"] as? Int ?? 0, at: Self.point(finger, offset), time: time) }
    }

    /// How far a turn of the wheel (one notch: `vscroll` or `hscroll` 1) moves the content, in points.
    private static var pointsPerNotch: CGFloat { 50 }

    /// The mouse wheel as an iPhone has it: a finger that drags the content under the pointer by the
    /// wheel's turn, then holds still before it lifts (the content moves, no fling).
    private func wheel(_ msg: Nrp.Message, at point: CGPoint) {
        let by = CGSize(width: -Self.number(msg["hscroll"]) * Self.pointsPerNotch, height: Self.number(msg["vscroll"]) * Self.pointsPerNotch)
        guard by != .zero else { return }
        // A finger of its own, in the recent past: down, the turn in four steps, held, lifted now.
        let id = 1_000_000
        let now = currentTime
        var t = now - 0.4
        touch(.began, id: id, at: point, time: t)
        for step in 1 ... 4 {
            t += 0.05
            let f = CGFloat(step) / 4
            touch(.moved, id: id, at: CGPoint(x: point.x + by.width * f, y: point.y + by.height * f), time: t)
        }
        let end = CGPoint(x: point.x + by.width, y: point.y + by.height)
        touch(.moved, id: id, at: end, time: now - 0.05)
        touch(.ended, id: id, at: end, time: now)
    }

    private static func number(_ v: Any?) -> CGFloat { CGFloat(v as? Double ?? Double(v as? Int ?? 0)) }
    private static func point(_ msg: [String: Any], _ offset: CGFloat) -> CGPoint {
        CGPoint(x: number(msg["x"]) / Device.scale, y: number(msg["y"]) / Device.scale - offset)
    }
}
