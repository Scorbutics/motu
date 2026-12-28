import AppleStubs
import Foundation
import MotuLab
import MotuProtocol
import MotuRaster
@_spi(Headless) import OpenSwiftUI
import SwiftUI
import UIKit

/// The device the Linux frames are drawn for: the iOS oracle's (an iPhone 16 Pro in the Simulator, as
/// its `display` answer records), so a frame from either can be laid over the other.
///
/// Another device (the iPad of the environment matrix) is MOTU_DEVICE: a profile of oracle/devices.json,
/// each value as the oracle's capture on that device answered it (`display`, `environment.safeArea`).
enum Device {
    /// The profile MOTU_DEVICE names (MOTU_DEVICES: the file, else oracle/devices.json beside the
    /// repo's swift/), or nil for the phone.
    private static let profile: [String: Any]? = {
        guard let name = ProcessInfo.processInfo.environment["MOTU_DEVICE"], !name.isEmpty, name != "iphone" else { return nil }
        let path = ProcessInfo.processInfo.environment["MOTU_DEVICES"]
            ?? URL(fileURLWithPath: #filePath).deletingLastPathComponent().appendingPathComponent("../../../../oracle/devices.json").path
        guard let data = FileManager.default.contents(atPath: path),
              let all = (try? JSONSerialization.jsonObject(with: data)) as? [String: Any],
              let devices = all["devices"] as? [String: Any], let profile = devices[name] as? [String: Any] else {
            fatalError("MOTU_DEVICE=\(name): no such device in \(path)")
        }
        // Measured, never guessed: a profile the oracle has not answered for yet cannot be drawn.
        for key in ["width", "height", "density", "safeArea", "statusBarHeight", "sizeClass"] where profile[key] == nil {
            fatalError("MOTU_DEVICE=\(name): \(key) is not measured yet (\(path): from the device's capture)")
        }
        return profile
    }()
    private static func value(_ key: String, _ phone: CGFloat) -> CGFloat {
        (profile?[key] as? Double).map { CGFloat($0) } ?? phone
    }
    static let name = (profile?["name"] as? String) ?? "iPhone 16 Pro"
    static let width: CGFloat = value("width", 402)
    static let height: CGFloat = value("height", 874)
    static let scale: CGFloat = value("density", 3)
    /// What the status bar and the home indicator keep clear on that phone.
    static let safeArea: EdgeInsets = {
        guard let a = profile?["safeArea"] as? [Double], a.count == 4 else { return EdgeInsets(top: 62, leading: 0, bottom: 34, trailing: 0) }
        return EdgeInsets(top: a[0], leading: a[1], bottom: a[2], trailing: a[3])
    }()
    /// Where the status bar ends: where a navigation bar begins (the oracle: a navigation stack's bar
    /// at 56.33 in the window, whether the stack fills the screen or begins lower).
    static let statusBarHeight: CGFloat = value("statusBarHeight", 56 + 1.0 / 3)
    /// Horizontal and vertical size classes, as the oracle's traits say (a phone in portrait: compact, regular).
    static let sizeClasses: (UserInterfaceSizeClass, UserInterfaceSizeClass) = {
        let named = (profile?["sizeClass"] as? [String]) ?? ["compact", "regular"]
        let of = { (s: String) -> UserInterfaceSizeClass in s == "regular" ? .regular : .compact }
        return (of(named.first ?? "compact"), of(named.last ?? "regular"))
    }()
    /// The window every view is drawn in, an island in its own frame too: the iOS host puts that
    /// frame at the window's top and gives its content no safe area, but a navigation stack inside
    /// still lays out its bar and content in the window (as UIKit's navigation controller does).
    static let window = _HeadlessWindow(size: CGSize(width: width, height: height), safeArea: safeArea, statusBarHeight: statusBarHeight)
    /// The phone's region, as the oracle's simulator records it (its `locale`). Not the process's:
    /// Foundation on Linux reads no locale from the environment (`Locale.current` is en_001).
    /// An app that is not in English is in its own language on that phone, its dates too (motu's recording of
    /// Racoon-Account-Book, run 51936490132: 2026年12月26日).
    static let locale: Locale = {
        guard let own = Bundle.main.object(forInfoDictionaryKey: "CFBundleDevelopmentRegion") as? String, own != "en",
              let language = Locale(identifier: own).language.languageCode?.identifier, language != "en",
              !Bundle.main.localizations.contains(where: { $0 == "en" || $0.hasPrefix("en-") || $0.hasPrefix("en_") }) else { return Locale(identifier: "en_US") }
        return Locale(identifier: "\(language)_US")
    }()
}

/// The renderer: the lagoon's requests, one at a time, on the main thread. The same protocol and the
/// same answers as the iOS renderer (../../Sources/MotuRenderer/Renderer.swift), drawn differently:
/// each arrangement is an OpenSwiftUI view graph with no window (`_HeadlessRenderer`); what it draws
/// comes back as data, which a surface (Skia, or MotuRaster's own canvas: Backend.swift) turns into
/// the frame's pixels and which gives the text of its semantics.
///
/// A slot is one island, the app's own view built from its seed, in its own frame (the device's
/// width, its own height) or in a PLACE of a region's root (`mount {screen: {root, param}}`): the
/// app's arrangement at the device's size, safe areas included. Its semantics are the engine's
/// accessibility tree, and a tap is a node's action, as VoiceOver's double tap is on iOS.
final class Renderer {
    let registry: [String: MotuIsland]
    private let roots: [String: MotuRoot]
    private let recorder: Recorder
    let fonts = FontSource()
    var slots: [String: Slot] = [:]
    private var screens: [String: Screen] = [:]
    /// The request being answered: an island's closure called now reports against it.
    private var current: (seq: Int, send: (Nrp.Message) -> Void)?

    init(registry: [String: MotuIsland], roots: [String: MotuRoot], recorder: Recorder) {
        // UIScreen, for the app: the device drawn.
        DeviceScreen.size = CGSize(width: Device.width, height: Device.height)
        DeviceScreen.scale = Device.scale
        UIKitCanvas.start(nil)
        Pictures.start(fonts: fonts)
        MainActor.assumeIsolated { MotuSharing.start() }
        self.registry = registry
        self.roots = roots
        self.recorder = recorder
    }

    /// The page streaming live frames (NRP `stream`): one per renderer process, as a device has one screen.
    var live: LiveStream?

    func answer(conn: Int, _ msg: Nrp.Message, peer: Peer?) {
        // What the server says (a connection closed) and what a live page says between frames (`ack`)
        // are not requests: nothing answers them, nothing records them.
        switch msg["type"] as? String {
        case "closed":
            if live?.conn == conn { stopStream() }
            return
        case "ack":
            if let live, live.conn == conn, let frame = msg["frame"] as? Int { live.ack(frame) }
            return
        default:
            break
        }
        guard let peer else { return }
        var replies: [Nrp.Message] = []
        let reply: (Nrp.Message) -> Void = { m in
            replies.append(m)
            peer.send(m)
        }
        let seq = msg["seq"] as? Int ?? -1
        current = (seq, reply)
        PrintTree.reset()
        do {
            reply(try answer(conn: conn, msg, seq: seq, peer: peer))
        } catch {
            reply(Nrp.errorFor(seq: seq, error))
        }
        current = nil
        recorder.record(conn: conn, request: msg, replies: replies)
    }

    // ------------------------------------------------------------------------------- requests

    private func answer(conn: Int, _ msg: Nrp.Message, seq: Int, peer: Peer) throws -> Nrp.Message {
        let type = msg["type"] as? String ?? ""
        let name = msg["slot"] as? String ?? ""
        let key = "\(conn)/\(name)"
        switch type {
        case "display":
            // The device is the oracle's: a page asking for another size is told the one it has.
            return ["type": "settled", "seq": seq, "slot": "", "display": Self.display, "environment": environment()]
        case "mount":
            guard let target = msg["target"] as? String else { throw Contradicted("mount without a target") }
            guard let island = registry[target] else {
                throw Contradicted("no island '\(target)' in the lagoon host's registry: the target is misspelt, or the registry is stale (run-renderer.sh generates it from the islands' targets)")
            }
            if let old = slots.removeValue(forKey: key) { remove(old) }
            // The phone's settings, when the seed asks for others (the environment matrix): the island never sees them.
            let (settings, withKnobs) = try Settings.take(from: msg["seed"] as? [String: Any] ?? [:])
            // The device's knobs (MotuProtocol.DeviceKnobs): what the app's service stubs answer.
            let (knobs, seed) = try DeviceKnobs.take(from: withKnobs)
            Knobs.reset()
            if let knobs { Knobs.set(knobs) }
            _ = Witnesses.take()
            let slot = Slot(name: name, target: target, island: island, seed: seed)
            slot.settings = settings
            // The lab's random stream from its seed: what the app draws at random is the oracle's.
            motu_lab_random_reset()
            slot.view = Self.under(settings, try island.make(Seed(seed), emitter(for: name)))
            if let spec = msg["screen"] as? [String: Any] {
                let screen = try screenFor(spec, conn: conn, placing: key)
                slot.screen = screen
                slot.place = spec["param"] as? String
                screen.views[slot.place!] = slot.view
            }
            slots[key] = slot
            return settled(slot, seq: seq)
        case "keys":
            guard let slot = slots[key] else { throw Contradicted("keys for '\(name)', which is not mounted") }
            let values = msg["values"] as? [String: Any] ?? [:]
            for (k, v) in values where k != Settings.key && k != DeviceKnobs.key { slot.seed[k] = v }
            if let knobs = values[DeviceKnobs.key] as? [String: Any] { Knobs.set(knobs) }
            // Live and with nothing to change (a page reading its islands again once the stream went
            // still), the view is left as it is: re-making it would restart what it runs.
            if !(values.isEmpty && live != nil) {
                slot.view = Self.under(slot.settings, try slot.island.make(Seed(slot.seed), emitter(for: name)))
                if let screen = slot.screen, let place = slot.place { screen.views[place] = slot.view }
            }
            // `live`: no settled frame (it would end what is animating first). The engine takes the
            // view as it is now; the stream's next frames show it, and the page reads the island again
            // once they go still.
            if msg["live"] as? Bool == true, let live {
                if let screen = slot.screen { screen.compose() } else { slot.compose() }
                live.forceFrame(whole: false)
                return ["type": "settled", "seq": seq, "slot": name, "live": true]
            }
            return settled(slot, seq: seq, pictured: msg["frame"] as? String != "none")
        case "stream":
            return try stream(msg, conn: conn, key: key, seq: seq, peer: peer)
        case "input":
            guard let slot = slots[key] else { throw Contradicted("input for '\(name)', which is not mounted") }
            let action = msg["action"] as? String ?? ""
            if action == "pointer" {
                guard let live, live.conn == conn else {
                    throw Contradicted("a pointer is live input: turn the stream on first (NRP stream)")
                }
                try pointer(msg, slot: slot, live: live)
                return ["type": "settled", "seq": seq, "slot": name, "live": true]
            }
            guard action == "tap" else {
                throw Contradicted("the Linux renderer answers settled taps only, not '\(action)', as the iOS renderer does")
            }
            try tap(slot, node: msg["node"] as? Int, text: msg["text"] as? String)
            return settled(slot, seq: seq)
        case "app":
            return try app(msg, conn: conn, seq: seq)
        case "unmount":
            if let slot = slots.removeValue(forKey: key) { remove(slot) }
            return ["type": "settled", "seq": seq, "slot": name, "unmounted": true]
        case "shutdown":
            exit(0)
        default:
            throw Contradicted("the Linux renderer does not answer '\(type)': it renders islands, screens and the app (display, mount, keys, input, stream, app, unmount)")
        }
    }

    /// The page's screen for `spec.root`, composed on first use; `spec.param` must be one of its places,
    /// and not one another slot already fills.
    private func screenFor(_ spec: [String: Any], conn: Int, placing key: String) throws -> Screen {
        guard let root = spec["root"] as? String, let param = spec["param"] as? String else {
            throw Contradicted("a screen names its root and the place (param) this island fills")
        }
        guard let made = roots[root] else {
            throw Contradicted("no root '\(root)' in the lagoon host's registry: the target is misspelt, or the registry is stale (run-renderer.sh generates it from the archipelagos' nativeRoot)")
        }
        guard made.places.contains(param) else {
            throw Contradicted("\(root) has no place '\(param)' (its places: \(made.places.joined(separator: ", ")))")
        }
        let id = "\(root)@\(conn)"
        if let taken = slots.first(where: { $0.key != key && $0.value.screen?.id == id && $0.value.place == param })?.value {
            throw Contradicted("the place '\(param)' of \(root) is already filled by \(taken.target)")
        }
        if let screen = screens[id] { return screen }
        let screen = Screen(id: id, root: root, make: made)
        screens[id] = screen
        return screen
    }

    func remove(_ slot: Slot) {
        guard let screen = slot.screen, let place = slot.place else { return }
        screen.views[place] = nil
        if !slots.values.contains(where: { $0.screen === screen }) { screens[screen.id] = nil }
    }

    /// The view under the phone's settings, in the engine's environment as a platform host puts the
    /// device's there (the iOS renderer's `under`): nothing changes without settings.
    static func under(_ settings: Settings?, _ view: AnyView) -> AnyView {
        guard let settings else { return view }
        var out = view
        if let scheme = settings.colorScheme { out = AnyView(out.environment(\.colorScheme, scheme == "dark" ? .dark : .light)) }
        if let size = settings.dynamicTypeSize, let i = Settings.sizes.firstIndex(of: size) { out = AnyView(out.dynamicTypeSize(DynamicTypeSize.allCases[i])) }
        if let direction = settings.layoutDirection { out = AnyView(out.environment(\.layoutDirection, direction == "rightToLeft" ? .rightToLeft : .leftToRight)) }
        if let locale = settings.locale { out = AnyView(out.environment(\.locale, Locale(identifier: locale))) }
        return out
    }

    func emitter(for slot: String) -> MotuEmit {
        { [weak self] name, args in
            guard let self, let current = self.current else { return } // called outside a request: nobody to tell
            current.send(Nrp.event(seq: current.seq, slot: slot, name: name, detail: args))
        }
    }

    // ------------------------------------------------------------------------------- settling

    /// The slot's arrangement once still, drawn: its frame, its text and what lies under them.
    /// Without a picture when not `pictured` (a live page, whose stream already shows the pixels).
    func settled(_ slot: Slot, seq: Int, pictured: Bool = true, moving: Bool = false) -> Nrp.Message {
        let started = Date()
        var frame: Frame
        var at: CGRect?
        var places: [String: CGRect] = [:]
        if moving, let engine = slot.screen?.renderer ?? slot.renderer {
            // Live, what moves is left moving: the view as it is now, its animations not run to their end
            // (a lifted finger's push slides in on the stream's frames, not at once in this reply).
            frame = slot.screen?.render(live: 0) ?? slot.render(live: 0)
            frame.nodes = engine.accessibilityNodes()
            if slot.screen != nil { at = frame.places[slot.place ?? ""] ?? .zero }
        } else if let screen = slot.screen {
            frame = screen.render()
            for (key, other) in slots where other.screen === screen {
                places[String(key.split(separator: "/", maxSplits: 1).last ?? "")] = frame.places[other.place ?? ""] ?? .zero
            }
            at = frame.places[slot.place ?? ""] ?? .zero
        } else {
            frame = slot.render()
        }
        let laidOut = Date()
        let (width, height) = (px(frame.size.width), px(frame.size.height))
        var png: Data?
        var drawn = laidOut
        if pictured {
            let canvas = Backend.current.surface(width: width, height: height, scale: Double(Device.scale))
            // Dark: the host's backdrop is the dark system background (the oracle's: black), not white.
            if slot.settings?.colorScheme == "dark" {
                canvas.fill(.rect, x: 0, y: 0, width: Double(frame.size.width), height: Double(frame.size.height), shading: .solid(RGBA(red: 0, green: 0, blue: 0)), opacity: 1)
            }
            Paint.draw(frame.items, on: canvas, fonts: fonts)
            drawn = Date()
            png = canvas.png()
        }
        let encoded = Date()
        let tree = Semantics.read(frame.nodes, in: at ?? CGRect(origin: .zero, size: frame.size), screen: slot.screen != nil)
        slot.nodes = tree.nodes
        var out: Nrp.Message = [
            "type": "settled", "seq": seq, "slot": slot.name,
            "width": max(1, width), "height": max(1, height), "density": Double(Device.scale),
            "semantics": ["text": tree.text, "size": tree.size, "nodes": tree.nodes.map(\.json)],
            "ms": Int(Date().timeIntervalSince(started) * 1000),
            // Where the time went: the engine (layout, settling, the snapshot), drawing, PNG encoding.
            "timing": [
                "engine": laidOut.timeIntervalSince(started) * 1000,
                "draw": drawn.timeIntervalSince(laidOut) * 1000,
                "encode": encoded.timeIntervalSince(drawn) * 1000,
            ],
            "inspect": ["v": 1, "views": Paint.inspect(frame)],
        ]
        if let png {
            out["png"] = png.base64EncodedString()
            out["pngSha256"] = Hash.hex(Hash.sha256([UInt8](png)))
        }
        // The engine's display list as it printed it for this frame (OPENSWIFTUI_PRINT_TREE=1).
        if let printed = PrintTree.take() { out["printTree"] = printed }
        if let screen = slot.screen, let at {
            out["screen"] = screen.root
            out["at"] = rect(at)
            out["places"] = places.mapValues(rect)
        }
        // What the app asked its device's services since the last answer, and the knobs they answered by
        // (Android's `happened` device events and `device`): the What-happened panel's lines.
        let happened = Witnesses.take()
        if !happened.isEmpty { out["happened"] = happened }
        let knobs = Knobs.state
        if !knobs.isEmpty { out["device"] = knobs }
        return out
    }

    /// A tap, as VoiceOver's double tap: the node's own action. By the node's index in the tree last
    /// answered, or by its text (exact first, then contained).
    func tap(_ slot: Slot, node: Int?, text: String?) throws {
        // `@x,y`: a finger at that point, for a control whose words say too little.
        if let point = text.flatMap(Self.point), node == nil {
            guard let renderer = slot.screen?.renderer ?? slot.renderer else { throw Contradicted("\(slot.target) is not drawn yet") }
            let taken = renderer.touch(.began, id: 0, at: point)
            _ = renderer.renderFrame(after: 0.05)
            renderer.touch(.ended, id: 0, at: point)
            guard taken else { throw Contradicted("nothing takes a touch at \(text ?? "")") }
            return
        }
        let (target, renderer) = try find(slot, node: node, text: text, "tap")
        // On an app's screen a button is touched at its middle, as XCTest's `tap()` does: a gesture in its label goes before
        // it (WaterMe's plants). A toggle is not: there the middle is beside the switch.
        if slot.touches, target.role == "button", !target.isToggle, target.bounds.count == 4, touch(target, renderer) { return }
        if renderer.performAccessibilityAction(on: target.engineID) { return }
        // An element with no action of its own: VoiceOver touches the screen at its middle, which an app
        // that takes the finger has gestures for (a row with `onTapGesture`).
        guard slot.touches, target.bounds.count == 4 else {
            throw Contradicted("'\(target.text)' did not act when activated: it is not a control VoiceOver could use either")
        }
        guard touch(target, renderer) else { throw Contradicted("'\(target.text)' has no action, and nothing takes a touch at its middle") }
    }

    /// A finger on an element's middle, where that is on the screen; whether anything took it.
    private func touch(_ target: Semantics.Node, _ renderer: _HeadlessRenderer) -> Bool {
        let b = target.bounds.map { CGFloat($0) / Device.scale }
        let middle = CGPoint(x: b[0] + b[2] / 2, y: b[1] + b[3] / 2)
        guard CGRect(x: 0, y: 0, width: Device.width, height: Device.height).contains(middle),
              renderer.touch(.began, id: 0, at: middle) else { return false }
        _ = renderer.renderFrame(after: 0.05)
        renderer.touch(.ended, id: 0, at: middle)
        return true
    }

    private static func point(_ text: String) -> CGPoint? {
        let parts = text.dropFirst().split(separator: ",").compactMap { Double($0) }
        return text.hasPrefix("@") && parts.count == 2 ? CGPoint(x: parts[0], y: parts[1]) : nil
    }

    /// A finger that goes down most of the screen in half a second.
    func swipeDown(_ slot: Slot) throws {
        guard let renderer = slot.screen?.renderer ?? slot.renderer else { throw Contradicted("\(slot.target) is not drawn yet") }
        let size = CGSize(width: Device.width, height: Device.height), top: CGFloat = 80, steps = 10
        func at(_ step: Int) -> CGPoint { CGPoint(x: size.width / 2, y: top + (size.height - 2 * top) * CGFloat(step) / CGFloat(steps)) }
        var time = renderer.currentTime
        renderer.touch(.began, id: 0, at: at(0), time: time)
        for step in 1 ... steps {
            time += 0.05
            _ = renderer.renderFrame(after: 0.05)
            renderer.touch(.moved, id: 0, at: at(step), time: time)
        }
        renderer.touch(.ended, id: 0, at: at(steps), time: time + 0.02)
    }

    /// Types into a field, named as a tap names a control, or into the only one there is.
    func type(_ typed: String, _ slot: Slot, node: Int?, into: String?) throws {
        let fields = slot.nodes.filter(\.editable)
        let (target, renderer) = try find(slot, node: node ?? (into == nil && fields.count == 1 ? fields[0].id : nil), text: into, "type into")
        guard renderer.type(typed, into: target.engineID) else { throw Contradicted("'\(target.text)' is not a field") }
    }

    private func find(_ slot: Slot, node: Int?, text: String?, _ what: String) throws -> (Semantics.Node, _HeadlessRenderer) {
        let nodes = slot.nodes
        let target: Semantics.Node?
        if let node {
            target = nodes.first { $0.id == node }
        } else if let text {
            target = nodes.first { $0.text == text } ?? nodes.first { $0.text.contains(text) }
        } else {
            throw Contradicted("a \(what == "tap" ? "tap" : "text") names a node or a text")
        }
        guard let target else {
            throw Contradicted("nothing to \(what) at \(node.map { "node \($0)" } ?? "'\(text ?? "")'") in \(slot.target); it shows: \(nodes.map(\.text).joined(separator: " | "))")
        }
        if target.disabled { throw Contradicted("'\(target.text)' is disabled") }
        guard let renderer = slot.screen?.renderer ?? slot.renderer else { throw Contradicted("\(slot.target) is not drawn yet") }
        return (target, renderer)
    }

    func px(_ v: CGFloat) -> Int { Int((v * Device.scale).rounded()) }

    private func rect(_ r: CGRect) -> [Int] { [px(r.minX), px(r.minY), px(r.width), px(r.height)] }

    static let display: [String: Any] = [
        "width": Double(Device.width), "height": Double(Device.height), "orientation": "portrait",
        "density": Double(Device.scale),
    ]

    /// What produced the frames, recorded with every answer.
    private func environment() -> [String: Any] {
        var uts = utsname()
        uname(&uts)
        let machine = withUnsafeBytes(of: &uts.machine) { String(decoding: $0.prefix { $0 != 0 }, as: UTF8.self) }
        return [
            "platform": "ios",
            "engine": "openswiftui",
            "system": "OpenSwiftUI on Linux (\(machine))",
            "device": "\(Device.name) (headless)",
            "font": fonts.path(italic: false).map { ($0 as NSString).lastPathComponent } ?? "none",
            "contentSize": "UICTContentSizeCategoryL",
            "style": "light",
            "locale": Device.locale.identifier,
            "sizeClass": [Device.sizeClasses.0 == .regular ? "regular" : "compact", Device.sizeClasses.1 == .regular ? "regular" : "compact"],
            "simulator": false,
        ]
    }
}

/// An arrangement once drawn: its size (points), what it drew, its accessibility tree (frames in its
/// points) and where its places landed.
struct Frame {
    var size: CGSize
    var items: [_HeadlessSnapshot.Item]
    var nodes: [_HeadlessAccessibilityNode] = []
    var places: [String: CGRect] = [:]
}

/// The view with the phone's settings, as a platform host puts them in its environment: the root a
/// renderer is made with, and every root it is updated to (a root without them is another view, and
/// would lose the phone's locale and window at its first update).
func onPhone(_ view: AnyView) -> AnyView {
    let phone = view.environment(\.locale, Device.locale).environment(\._headlessWindow, Device.window)
    // The engine's own default is regular in both, an iPad's: a phone in portrait is compact in width
    // (the oracle's traits), or an app that adapts shows its iPad layout and its sheets an iPad's form.
    return AnyView(phone.environment(\.horizontalSizeClass, Device.sizeClasses.0).environment(\.verticalSizeClass, Device.sizeClasses.1))
}

/// A renderer that builds its accessibility tree: what the lagoon reads, and what a tap acts on.
/// `touches`: the finger reaches the view's gestures (the app on the phone screen, used live).
private func makeRenderer(_ view: AnyView, width: CGFloat, height: CGFloat? = nil, safeArea: EdgeInsets = EdgeInsets(), touches: Bool = false) -> _HeadlessRenderer {
    let renderer = _HeadlessRenderer(rootView: onPhone(view), width: width, height: height, scale: Device.scale, safeArea: safeArea, touches: touches)
    renderer.enableAccessibility()
    return renderer
}

/// Renders until two passes draw the same thing (a state set while drawing, as a navigation title,
/// takes a pass to show): five at most. An app's animation that never ends draws something else at each
/// pass: `app` stops where it is after the pass that has been through ten seconds of it.
private func settle(_ renderer: _HeadlessRenderer, app: Bool = false) -> _HeadlessSnapshot {
    let encoder = JSONEncoder()
    var last = renderer.render()
    var lastData = try? encoder.encode(last)
    for _ in 0..<4 {
        if app, renderer.isEndless { return last }
        let next = renderer.render()
        let data = try? encoder.encode(next)
        if data == lastData { return next }
        (last, lastData) = (next, data)
    }
    return last
}

/// A region's root, composed for one page: the app's arrangement at the device's size, every placed
/// island in its place.
final class Screen {
    let id: String
    let root: String
    let make: MotuRoot
    var views: [String: AnyView] = [:]
    private(set) var renderer: _HeadlessRenderer?

    init(id: String, root: String, make: MotuRoot) {
        self.id = id
        self.root = root
        self.make = make
    }

    /// Each place carries two markers under it, fills nobody can see whose alpha names the place: one
    /// over its whole extent, one point at its origin (which an empty place, drawing nothing, still
    /// draws). They are where the place landed, and are taken out before the frame is painted.
    ///
    /// LIVE (`live`: seconds since the frame before): one frame of the arrangement as it is, the clock
    /// moved on by that much, nothing settled, no accessibility tree read.
    func render(live: Double? = nil) -> Frame {
        let places = make.places
        if let live, let renderer {
            return frame(renderer.renderFrame(after: live), places: places, nodes: [])
        }
        compose()
        return frame(settle(renderer!), places: places, nodes: renderer!.accessibilityNodes())
    }

    /// The arrangement as it is now, every island in its place, handed to the engine (made the first
    /// time): rendered by whoever renders next.
    func compose() {
        let places = make.places
        let views = self.views
        let view = make.make { name in
            let index = places.firstIndex(of: name) ?? 0
            return AnyView(
                (views[name] ?? AnyView(EmptyView()))
                    // Its own extent: a colour goes on under the safe area (a bar over it) unless told not to.
                    .background(Marker.color(index), ignoresSafeAreaEdges: [])
                    .background(Marker.color(index, origin: true).frame(width: 1, height: 1), alignment: .topLeading)
            )
        }
        if let renderer {
            renderer.update(rootView: onPhone(view))
        } else {
            renderer = makeRenderer(view, width: Device.width, height: Device.height, safeArea: Device.safeArea)
        }
    }

    private func frame(_ snapshot: _HeadlessSnapshot, places: [String], nodes: [_HeadlessAccessibilityNode]) -> Frame {
        var frame = Frame(size: CGSize(width: snapshot.width, height: snapshot.height), items: [], nodes: nodes)
        var origins: [String: CGPoint] = [:]
        for item in snapshot.items {
            if let (index, origin) = Marker.index(item) {
                guard index < places.count else { continue }
                if origin { origins[places[index]] = item.rect.origin } else { frame.places[places[index]] = item.rect }
            } else {
                frame.items.append(item)
            }
        }
        // An empty place draws no extent, but still sits somewhere: where its origin marker is.
        for (place, origin) in origins where frame.places[place] == nil {
            frame.places[place] = CGRect(origin: origin, size: .zero)
        }
        return frame
    }
}

enum Marker {
    /// Place `index`'s extent marker is alpha (index + 1)/1024; its origin marker, (index + 9)/1024.
    static func color(_ index: Int, origin: Bool = false) -> Color {
        Color(.sRGB, red: 0, green: 0, blue: 0, opacity: Double(index + (origin ? 9 : 1)) / 1024)
    }

    static func index(_ item: _HeadlessSnapshot.Item) -> (Int, origin: Bool)? {
        guard item.kind == .fill, let c = item.color, c.red == 0, c.green == 0, c.blue == 0, c.alpha < 0.02 else { return nil }
        let n = Int((Double(c.alpha) * 1024).rounded())
        return n >= 9 ? (n - 9, true) : (n - 1, false)
    }
}

/// One mounted island.
final class Slot {
    let name: String
    let target: String
    let island: MotuIsland
    var seed: [String: Any]
    /// The phone's settings it is drawn under, when not the device's own (the environment matrix).
    var settings: Settings?
    var view = AnyView(EmptyView())
    var screen: Screen?
    var place: String?
    /// The tree last answered: what a tap names.
    var nodes: [Semantics.Node] = []
    /// The finger reaches the view's gestures (a whole app on the phone screen, NRP `app`); otherwise a
    /// live tap is the node's action, as for every island the checks render.
    var touches = false
    private(set) var renderer: _HeadlessRenderer?
    /// How far down the view was moved to centre it in its frame, last drawn (points).
    private(set) var liveOffset: CGFloat = 0

    init(name: String, target: String, island: MotuIsland, seed: [String: Any]) {
        self.name = name
        self.target = target
        self.island = island
        self.seed = seed
    }

    /// In its own frame: the device's width and the height the view asks for, rounded up to a whole
    /// point and laid out at it (as the iOS host sizes its hosting view). No safe area around it.
    /// A whole app is its window instead: the device's size, safe areas included.
    ///
    /// LIVE (`live`: seconds since the frame before): one frame of the view as it is, the clock moved on
    /// by that much, at the size it has, nothing settled, no accessibility tree read.
    func render(live: Double? = nil) -> Frame {
        if let live, let renderer {
            let snapshot = renderer.renderFrame(after: live)
            return fitted(snapshot, nodes: { [] })
        }
        compose()
        return fitted(settle(renderer!, app: island.fillsScreen), nodes: { self.renderer!.accessibilityNodes() })
    }

    /// The view as it is now, handed to the engine (made the first time): rendered by whoever renders next.
    func compose() {
        if let renderer {
            renderer.update(rootView: onPhone(view))
        } else if island.fillsScreen {
            renderer = makeRenderer(view, width: Device.width, height: Device.height, safeArea: Device.safeArea, touches: touches)
        } else {
            renderer = makeRenderer(view, width: Device.width)
            renderer?.roundsFittingHeightUp = true
        }
    }

    /// The snapshot in the island's own frame: the screen's size for a whole app, else a whole number
    /// of points high, the view centred in it.
    private func fitted(_ snapshot: _HeadlessSnapshot, nodes: () -> [_HeadlessAccessibilityNode]) -> Frame {
        if island.fillsScreen {
            return Frame(size: CGSize(width: Device.width, height: Device.height), items: snapshot.items, nodes: nodes())
        }
        let height = max(1, min(ceil(snapshot.height - 0.001), 20_000))
        let dy = (height - snapshot.height) / 2
        let items = snapshot.items.map { item in
            var item = item
            item.frame[1] += dy
            return item
        }
        liveOffset = dy
        let nodes = nodes().map { node in
            var node = node
            node.frame?[1] += dy
            return node
        }
        return Frame(size: CGSize(width: Device.width, height: height), items: items, nodes: nodes)
    }
}

extension _HeadlessSnapshot.Item {
    var rect: CGRect { CGRect(x: frame[0], y: frame[1], width: frame[2], height: frame[3]) }
}
