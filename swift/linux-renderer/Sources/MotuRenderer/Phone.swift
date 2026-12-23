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
    /// navigation title, takes a pass to show): five at most.
    func settle<Encoded: Equatable>(_ encoded: (_HeadlessSnapshot) -> Encoded) -> _HeadlessSnapshot {
        var last = render(), was = encoded(last)
        for _ in 0 ..< 4 {
            let next = render(), now = encoded(next)
            if now == was { return next }
            (last, was) = (next, now)
        }
        return last
    }

    /// A tap, as VoiceOver's double tap: the node's own action. By the node's index in the tree last
    /// answered, or by its text (exact first, then contained).
    static func tap(_ msg: Nrp.Message, among nodes: [Semantics.Node], of target: String, on renderer: _HeadlessRenderer?) throws {
        let id = msg["node"] as? Int, text = msg["text"] as? String
        guard id != nil || text != nil else { throw Contradicted("a tap names a node or a text") }
        let node = id.map { id in nodes.first { $0.id == id } }
            ?? text.flatMap { text in nodes.first { $0.text == text } ?? nodes.first { $0.text.contains(text) } }
        guard let node else {
            throw Contradicted("nothing to tap at \(id.map { "node \($0)" } ?? "'\(text ?? "")'") in \(target); it shows: \(nodes.map(\.text).joined(separator: " | "))")
        }
        if node.disabled { throw Contradicted("'\(node.text)' is disabled") }
        guard let renderer, renderer.performAccessibilityAction(on: node.engineID) else {
            throw Contradicted("'\(node.text)' did not act when activated: it is not a control VoiceOver could use either")
        }
    }

    /// One phase of the finger as touches: `down` and `up` (and `cancel`) carry the finger, `move` every finger
    /// that moved (`pointers`). Device pixels on the page, points in the view, which is `offset` down its frame.
    func touch(_ msg: Nrp.Message, offset: CGFloat = 0) {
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
        for finger in fingers { touch(phase, id: finger["id"] as? Int ?? 0, at: Self.point(finger, offset)) }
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
