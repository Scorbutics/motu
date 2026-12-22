#if os(WASI)
import AppleStubs
import Foundation
import MotuProtocol
@_spi(Headless) import OpenSwiftUI

/// The lagoon host in a BROWSER: the app's islands, rendered by OpenSwiftUI compiled to WebAssembly, for the
/// page that loaded this module (packages/ios-wasm). The host (motu/wasm, around the same generated registry
/// as the Linux and iOS hosts) exports `motu_start`, which makes one.
///
/// It answers the NRP requests the Linux renderer answers, with two differences. A frame is data (the binary
/// display list, the fork's Docs/BinaryDisplayList.md), which the page draws: an answer that has one says
/// `frame: "follows"`. And nothing is pushed: the page asks for each live frame (`tick`), as it does of the
/// Android renderer in a browser.
public final class BrowserLagoon {
    nonisolated(unsafe) static var shared: BrowserLagoon?

    private let registry: [String: MotuIsland]
    private var slots: [String: BrowserSlot] = [:]
    /// The slot whose frames the page asks for: the last one a request named.
    private var live: BrowserSlot?
    private var replies: [Nrp.Message] = []
    private var seq = 0
    /// The last answer's frame.
    private(set) var frame: [UInt8] = []

    static let appSlot = "app"

    /// Makes the lagoon this module answers for.
    public static func start(registry: [String: MotuIsland]) {
        Tasks.install()
        shared = BrowserLagoon(registry: registry)
    }

    private init(registry: [String: MotuIsland]) { self.registry = registry }

    func request(_ text: String) -> [Nrp.Message] {
        replies = []
        guard let msg = Nrp.parse(text) else { return [Nrp.error(seq: 0, code: 1, message: "not an NRP message")] }
        seq = msg["seq"] as? Int ?? -1
        do {
            replies.append(try answer(msg))
        } catch {
            replies.append(Nrp.errorFor(seq: seq, error))
        }
        return replies
    }

    private func answer(_ msg: Nrp.Message) throws -> Nrp.Message {
        let name = msg["slot"] as? String ?? ""
        switch msg["type"] as? String ?? "" {
        case "hello":
            return ["type": "ready", "seq": seq, "v": Nrp.version, "platform": "ios", "renderer": "openswiftui-wasm"]
        case "display":
            display(msg)
            return ["type": "settled", "seq": seq, "slot": "", "display": [
                "width": Double(Device.width), "height": Double(Device.height),
                "orientation": Device.width > Device.height ? "landscape" : "portrait", "density": Double(Device.scale),
            ], "environment": ["platform": "ios", "engine": "openswiftui", "system": "OpenSwiftUI in WebAssembly", "device": "\(Device.name) (headless)"]]
        case "mount":
            guard let target = msg["target"] as? String else { throw Contradicted("mount without a target") }
            guard msg["screen"] == nil else { throw Contradicted("the in-browser renderer mounts no region's root yet") }
            let island = try entry(target)
            Knobs.reset()
            _ = Witnesses.take()
            let (_, seed) = try DeviceKnobs.take(from: msg["seed"] as? [String: Any] ?? [:])
            let slot = BrowserSlot(name: name, target: target, island: island, seed: seed)
            slot.view = try island.make(Seed(seed), emitter(for: name))
            slots[name] = slot
            live = slot
            return settled(slot)
        case "keys":
            let slot = try mounted(name)
            for (k, v) in msg["values"] as? [String: Any] ?? [:] where k != DeviceKnobs.key { slot.seed[k] = v }
            slot.view = try slot.island.make(Seed(slot.seed), emitter(for: name))
            slot.compose()
            return settled(slot)
        case "input":
            let slot = try mounted(name)
            if msg["action"] as? String == "pointer" {
                live = slot
                pointer(msg, slot: slot)
                return ["type": "settled", "seq": seq, "slot": name, "live": true]
            }
            try tap(slot, msg)
            return settled(slot)
        case "tick":
            return tick(msg)
        case "app":
            return try app(msg)
        case "unmount":
            if let slot = slots.removeValue(forKey: name), live === slot { live = nil }
            return ["type": "settled", "seq": seq, "slot": name, "unmounted": true]
        default:
            throw Contradicted("the in-browser iOS renderer does not answer '\(msg["type"] ?? "")' (it answers display, mount, keys, input, tick, app, unmount)")
        }
    }

    /// The display the page asks for (`width`, `height`, in points), or the device's own again (`reset`).
    /// What is mounted is laid out again at it, its state kept, as when a phone turns.
    private func display(_ msg: Nrp.Message) {
        let before = Device.asked
        if msg["reset"] as? Bool == true {
            Device.asked = nil
        } else if msg["width"] != nil, msg["height"] != nil {
            let side = { [self] (v: Any?) in CGFloat(min(max(number(v), 200), 2000).rounded()) }
            Device.asked = CGSize(width: side(msg["width"]), height: side(msg["height"]))
        }
        guard Device.asked != before else { return }
        for slot in slots.values { slot.resized() }
    }

    private func entry(_ target: String) throws -> MotuIsland {
        guard let island = registry[target] else {
            throw Contradicted("no island '\(target)' in this module (it has \(registry.keys.sorted().joined(separator: ", ")))")
        }
        return island
    }

    private func mounted(_ name: String) throws -> BrowserSlot {
        guard let slot = slots[name] else { throw Contradicted("'\(name)' is not mounted") }
        return slot
    }

    private func emitter(for slot: String) -> MotuEmit {
        { [weak self] name, args in
            guard let self else { return }
            replies.append(Nrp.event(seq: seq, slot: slot, name: name, detail: args))
        }
    }

    // MARK: The app on the phone (Linux: AppMode.swift)

    private func app(_ msg: Nrp.Message) throws -> Nrp.Message {
        let action = msg["action"] as? String ?? ""
        switch action {
        case "launch":
            let apps = registry.filter { $0.value.fillsScreen }.keys.sorted()
            guard let target = msg["activity"] as? String ?? (apps.count == 1 ? apps[0] : nil) else {
                throw Contradicted("the screen names the app it launches: \(apps.joined(separator: ", "))")
            }
            let island = try entry(target)
            guard island.fillsScreen else { throw Contradicted("'\(target)' is an island, not a whole app") }
            // A launch is a fresh install: the device's knobs back to its own, nothing witnessed yet.
            Knobs.reset()
            _ = Witnesses.take()
            MainActor.assumeIsolated { _HeadlessNavigation.reset() }
            let slot = BrowserSlot(name: Self.appSlot, target: target, island: island, seed: [:])
            slot.view = try island.make(Seed([:]), emitter(for: Self.appSlot))
            slots[Self.appSlot] = slot
            live = slot
        case "state", "answer":
            break
        case "back":
            if MainActor.assumeIsolated({ _HeadlessNavigation.back() }) { try mounted(Self.appSlot).changed = true }
        case "tap":
            try tap(try mounted(Self.appSlot), msg)
        case "device":
            if let set = msg["set"] as? [String: Any] { Knobs.set(set) }
        case "pointer":
            let slot = try mounted(Self.appSlot)
            live = slot
            pointer(msg, slot: slot)
            let phase = msg["phase"] as? String ?? ""
            // Live, a lift is answered at once as well: the page's ticks draw what it set in motion and say
            // what happened, and the page asks for the app's text when that has come to rest (`tick`).
            if phase == "up", slot.ticked { slot.unread = 0 }
            guard phase == "up", !slot.ticked else { return ["type": "settled", "seq": seq, "slot": Self.appSlot, "live": true, "phase": phase] }
        case "key", "text":
            throw Contradicted("the in-browser iOS renderer sends no keyboard to an app yet: the finger only")
        default:
            throw Contradicted("app action '\(action)': one of launch, tap, pointer, back, answer, device, state")
        }
        let slot = try mounted(Self.appSlot)
        return state(of: slot, in: settled(slot, pictured: msg["picture"] as? Bool ?? false))
    }

    /// `reply` as the app's state: which app it is, and what happened.
    private func state(of slot: BrowserSlot, in reply: Nrp.Message) -> Nrp.Message {
        var out = reply
        out["activity"] = slot.target
        out["title"] = String(slot.target.split(separator: ".").first ?? Substring(slot.target))
        out["stack"] = [slot.target]
        if out["happened"] == nil { out["happened"] = [[String: Any]]() }
        return out
    }

    // MARK: Frames

    /// The slot's state and, when `pictured`, its frame. Until the page has asked for live frames the view is
    /// settled (its animations run to their end); after, it is as it is: what an action set in motion is
    /// left to the ticks.
    private func settled(_ slot: BrowserSlot, pictured: Bool = true) -> Nrp.Message {
        let started = Date()
        slot.unread = nil
        _ = Callback.drain()
        _ = Tasks.drain()
        slot.render(settling: !slot.ticked)
        let tree = Semantics.read(slot.nodes(), in: CGRect(origin: .zero, size: slot.size), screen: false)
        slot.semantics = tree.nodes
        var out: Nrp.Message = [
            "type": "settled", "seq": seq, "slot": slot.name, "density": Double(Device.scale),
            "width": slot.pixels.width, "height": slot.pixels.height,
            "semantics": ["text": tree.text, "size": tree.size, "nodes": tree.nodes.map(\.json)],
            "ms": Int(Date().timeIntervalSince(started) * 1000),
        ]
        if pictured { follow(slot, in: &out) }
        let happened = Witnesses.take()
        if !happened.isEmpty { out["happened"] = happened }
        let knobs = Knobs.state
        if !knobs.isEmpty { out["device"] = knobs }
        return out
    }

    private func follow(_ slot: BrowserSlot, in out: inout Nrp.Message) {
        frame = slot.drawn
        out["frame"] = "follows"
    }

    /// One live frame: the engine's clock moved on by `dtMs`. No frame when the engine wants none.
    private func tick(_ msg: Nrp.Message) -> Nrp.Message {
        var out: Nrp.Message = ["type": "settled", "seq": seq, "slot": live?.name ?? "", "animating": false]
        guard let slot = live else { return out }
        let first = !slot.ticked
        slot.ticked = true
        let elapsed = Double(msg["dtMs"] as? Int ?? 16) / 1000
        let called = Callback.drain()
        let ran = Tasks.drain()
        let wants = slot.nextFrameIn
        slot.waited += elapsed
        if first || called || ran || slot.changed || wants.map({ $0 <= slot.waited + 0.001 }) ?? false {
            // Coming out of stillness (a tap, a task's next step), the clock moves by one display interval,
            // as a display link's first frame; what the page waited is not animated through at once.
            let step = slot.moving ? min(slot.waited, 0.25) : 1.0 / 60
            slot.render(live: step)
            follow(slot, in: &out)
            out["density"] = Double(Device.scale)
            out["width"] = slot.pixels.width
            out["height"] = slot.pixels.height
        }
        let next = [slot.nextFrameIn, Tasks.next].compactMap { $0 }.min()
        slot.moving = next.map { $0 < 0.1 } ?? false
        out["animating"] = slot.moving
        if let next, !slot.moving { out["wakeInMs"] = Int((next * 1000).rounded(.up)) }
        guard slot.name == Self.appSlot else { return out }
        if let waited = slot.unread { slot.unread = waited + elapsed }
        if slot.moving, let waited = slot.unread, waited > 1 {
            // An app that never comes to rest (an animation without end): its text is read all the same.
            out["app"] = state(of: slot, in: settled(slot, pictured: false))
        } else {
            let happened = Witnesses.take()
            if !happened.isEmpty {
                var said: Nrp.Message = ["type": "settled", "seq": seq, "happened": happened]
                let knobs = Knobs.state
                if !knobs.isEmpty { said["device"] = knobs }
                out["app"] = state(of: slot, in: said)
            }
        }
        return out
    }

    // MARK: Input

    private func tap(_ slot: BrowserSlot, _ msg: Nrp.Message) throws {
        let text = msg["text"] as? String
        let node = (msg["node"] as? Int).map { id in slot.semantics.first { $0.id == id } }
            ?? slot.semantics.first { $0.text == text } ?? slot.semantics.first { $0.text.contains(text ?? "\u{0}") }
        guard let node else { throw Contradicted("nothing to tap there in \(slot.target); it shows: \(slot.semantics.map(\.text).joined(separator: " | "))") }
        if node.disabled { throw Contradicted("'\(node.text)' is disabled") }
        guard slot.renderer?.performAccessibilityAction(on: node.engineID) == true else {
            throw Contradicted("'\(node.text)' did not act when activated")
        }
        slot.changed = true
    }

    private func number(_ v: Any?) -> Double { v as? Double ?? Double(v as? Int ?? 0) }

    /// The finger: device pixels on the page, points in the view.
    private func pointer(_ msg: Nrp.Message, slot: BrowserSlot) {
        guard let engine = slot.renderer else { return }
        slot.changed = true
        let at = { [self] (m: [String: Any]) in
            CGPoint(x: number(m["x"]) / Double(Device.scale), y: number(m["y"]) / Double(Device.scale) - Double(slot.offset))
        }
        let phase: _HeadlessRenderer.TouchPhase
        switch msg["phase"] as? String {
        case "down": phase = .began
        case "move": phase = .moved
        case "up": phase = .ended
        case "cancel": phase = .cancelled
        case "scroll": return wheel(msg, at: at(msg), engine: engine)
        default: return
        }
        for finger in msg["pointers"] as? [[String: Any]] ?? [msg] {
            engine.touch(phase, id: finger["id"] as? Int ?? 0, at: at(finger))
        }
    }

    /// The mouse wheel as an iPhone has it (Linux: Live.swift's `wheel`): a finger that drags the content by
    /// the wheel's turn, then holds still before it lifts. 50 points a notch.
    private func wheel(_ msg: Nrp.Message, at point: CGPoint, engine: _HeadlessRenderer) {
        let dx = -number(msg["hscroll"]) * 50, dy = number(msg["vscroll"]) * 50
        guard dx != 0 || dy != 0 else { return }
        let id = 1_000_000, now = engine.currentTime
        engine.touch(.began, id: id, at: point, time: now - 0.4)
        for step in 1 ... 4 {
            let f = Double(step) / 4
            engine.touch(.moved, id: id, at: CGPoint(x: Double(point.x) + dx * f, y: Double(point.y) + dy * f), time: now - 0.4 + 0.05 * Double(step))
        }
        let end = CGPoint(x: Double(point.x) + dx, y: Double(point.y) + dy)
        engine.touch(.moved, id: id, at: end, time: now - 0.05)
        engine.touch(.ended, id: id, at: end, time: now)
    }
}

/// One mounted island, or the app: a whole app on the device's screen, an island in its own frame (the
/// device's width, the height it asks for), as the Linux renderer's Slot.
final class BrowserSlot {
    let name: String
    let target: String
    let island: MotuIsland
    var seed: [String: Any]
    var view = AnyView(EmptyView())
    private(set) var renderer: _HeadlessRenderer?
    private var snapshot: _HeadlessSnapshot?
    /// How far down an island was moved to centre it in a whole number of points.
    private(set) var offset: CGFloat = 0
    /// The tree last answered: what a tap names.
    var semantics: [Semantics.Node] = []
    /// The page asks for live frames of it.
    var ticked = false
    /// Input acted since the last frame.
    var changed = false
    /// The last tick said it was animating, and the time ticked since the last frame.
    var moving = false
    var waited = 0.0
    /// Seconds since a finger lifted, until the app's text is read again.
    var unread: Double?

    init(name: String, target: String, island: MotuIsland, seed: [String: Any]) {
        self.name = name
        self.target = target
        self.island = island
        self.seed = seed
    }

    var size: CGSize {
        if island.fillsScreen { return CGSize(width: Device.width, height: Device.height) }
        return CGSize(width: Device.width, height: max(1, min((CGFloat(snapshot?.height ?? 1) - 0.001).rounded(.up), 20000)))
    }

    var pixels: (width: Int, height: Int) {
        (Int((size.width * Device.scale).rounded()), Int((size.height * Device.scale).rounded()))
    }

    var nextFrameIn: Double? { renderer?.nextFrameIn }

    func compose() {
        if let renderer {
            renderer.update(rootView: onPhone(view))
            return
        }
        let made = _HeadlessRenderer(
            rootView: onPhone(view), width: Device.width, height: island.fillsScreen ? Device.height : nil,
            scale: Device.scale, safeArea: island.fillsScreen ? Device.safeArea : EdgeInsets(), touches: true
        )
        made.roundsFittingHeightUp = !island.fillsScreen
        // Off screen is off the display list: a long list costs what it shows.
        made.cullsToBounds = island.fillsScreen
        made.enableAccessibility()
        renderer = made
    }

    /// The device's display changed.
    func resized() {
        guard let renderer else { return }
        renderer.resize(
            width: Device.width, height: island.fillsScreen ? Device.height : nil,
            safeArea: island.fillsScreen ? Device.safeArea : EdgeInsets()
        )
        renderer.update(rootView: onPhone(view))
        changed = true
    }

    /// Settling: until two passes draw the same thing (a state set while drawing, as a navigation title,
    /// takes a pass to show), five at most. Otherwise the view as it is now, the clock where it is.
    func render(settling: Bool) {
        if renderer == nil { compose() }
        guard let renderer else { return }
        changed = false
        guard settling else { return take(renderer.renderFrame(after: 0)) }
        var last = renderer.render()
        var bytes = last.binaryEncoded()
        for _ in 0 ..< 4 {
            let next = renderer.render()
            let encoded = next.binaryEncoded()
            last = next
            if encoded == bytes { break }
            bytes = encoded
        }
        take(last)
    }

    func render(live elapsed: Double) {
        if renderer == nil { compose() }
        guard let renderer else { return }
        changed = false
        waited = 0
        take(renderer.renderFrame(after: elapsed))
    }

    private func take(_ next: _HeadlessSnapshot) {
        snapshot = next
        offset = island.fillsScreen ? 0 : (size.height - CGFloat(next.height)) / 2
    }

    /// The frame, as the page reads it.
    var drawn: [UInt8] {
        guard var out = snapshot else { return [] }
        if offset != 0 {
            for i in out.items.indices { out.items[i].frame[1] += offset }
        }
        return out.binaryEncoded()
    }

    func nodes() -> [_HeadlessAccessibilityNode] {
        (renderer?.accessibilityNodes() ?? []).map { node in
            var node = node
            node.frame?[1] += offset
            return node
        }
    }
}
#endif
