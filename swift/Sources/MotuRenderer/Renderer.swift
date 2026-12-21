import Combine
import CryptoKit
import MotuProtocol
import SwiftUI
import UIKit

/// The renderer: the lagoon's requests, one at a time, on the main thread.
///
/// A slot is one island, the app's own view built from its seed. It lives in an ARRANGEMENT: its own
/// frame (the device's width, its own height), or a PLACE of a region's root (`mount {screen: {root,
/// param}}`): the app's arrangement composed once per page at the device's size, every placed island in
/// its place. After every request the renderer waits until the view is still, then answers with its
/// frame and its accessibility tree: the tree is what the lagoon draws as text over the frame, what
/// `expectRender` reads and what a flow's `click` finds. In a screen the frame is the WHOLE screen, `at`
/// says where the slot sits in it, and `places` where every placed slot does (device pixels), as the
/// Android renderer answers.
@MainActor
final class Renderer {
    let registry: [String: MotuIsland]
    private let roots: [String: MotuRoot]
    let stage: UIViewController
    private let recorder: Recorder
    var slots: [String: Slot] = [:]
    private var screens: [String: Screen] = [:]
    private var queue: [(conn: Int, msg: Nrp.Message, send: (Nrp.Message) -> Void)] = []
    private var draining = false
    /// The request being answered: an island's closure called now reports against it.
    private var current: (seq: Int, send: (Nrp.Message) -> Void)?

    init(registry: [String: MotuIsland], roots: [String: MotuRoot], stage: UIViewController, recorder: Recorder) {
        self.registry = registry
        self.roots = roots
        self.stage = stage
        self.recorder = recorder
    }

    func enqueue(conn: Int, msg: Nrp.Message, send: @escaping (Nrp.Message) -> Void) {
        queue.append((conn, msg, send))
        guard !draining else { return }
        draining = true
        Task { await drain() }
    }

    private func drain() async {
        while !queue.isEmpty {
            let r = queue.removeFirst()
            var replies: [Nrp.Message] = []
            let send: (Nrp.Message) -> Void = { m in
                replies.append(m)
                r.send(m)
            }
            let seq = r.msg["seq"] as? Int ?? -1
            current = (seq, send)
            PrintTree.reset()
            do {
                send(try await answer(conn: r.conn, r.msg, seq: seq))
            } catch {
                send(Nrp.errorFor(seq: seq, error))
            }
            current = nil
            recorder.record(conn: r.conn, request: r.msg, replies: replies)
        }
        draining = false
    }

    // ------------------------------------------------------------------------------- requests

    private func answer(conn: Int, _ msg: Nrp.Message, seq: Int) async throws -> Nrp.Message {
        let type = msg["type"] as? String ?? ""
        let name = msg["slot"] as? String ?? ""
        let key = "\(conn)/\(name)"
        switch type {
        case "display":
            // The device's display is the Simulator's: a page asking for another size is told the one it has.
            return ["type": "settled", "seq": seq, "slot": "", "display": Environment.display(stage.view.window),
                    "environment": Environment.describe(stage.view.window)]
        case "mount":
            guard let target = msg["target"] as? String else { throw Contradicted("mount without a target") }
            guard let island = registry[target] else {
                throw Contradicted("no island '\(target)' in the lagoon host's registry: the target is misspelt, or the registry is stale (run-renderer.sh generates it from the islands' targets)")
            }
            if let old = slots.removeValue(forKey: key) { remove(old) }
            // The phone's settings, when the seed asks for others (the environment matrix): the island never sees them.
            let (settings, withKnobs) = try Settings.take(from: msg["seed"] as? [String: Any] ?? [:])
            // The device's knobs (MotuProtocol.DeviceKnobs): the Simulator's are set from outside the
            // app (simctl), never by it, so the answer says which the device does not answer as asked: such a frame is not
            // the oracle's for those knobs (scored unverified). The clipboard is applied here: the system's
            // pasteboard, which the app reads whoever wrote it.
            let (knobs, seed) = try DeviceKnobs.take(from: withKnobs)
            let slot = Slot(name: name, target: target, island: island, seed: seed)
            slot.settings = settings
            slot.unappliedKnobs = Self.apply(knobs, mount: true)
            // In the lab build, the lab's random stream from its seed (lab_random.c): what the app
            // draws at random is what the Linux engine draws.
            LabRandom.reset()
            slot.view = Self.under(settings, try island.make(Seed(seed), emitter(for: name)))
            if let spec = msg["screen"] as? [String: Any] {
                let screen = try screenFor(spec, conn: conn, placing: key)
                slot.screen = screen
                slot.place = spec["param"] as? String
                screen.model.views[slot.place!] = slot.view
            } else {
                slot.attach(to: stage)
            }
            slots[key] = slot
            return try await settled(slot, seq: seq)
        case "keys":
            guard let slot = slots[key] else { throw Contradicted("keys for '\(name)', which is not mounted") }
            for (k, v) in msg["values"] as? [String: Any] ?? [:] where k != Settings.key && k != DeviceKnobs.key { slot.seed[k] = v }
            if let knobs = (msg["values"] as? [String: Any])?[DeviceKnobs.key] as? [String: Any] {
                slot.unappliedKnobs = Array(Set(slot.unappliedKnobs).union(Self.apply(knobs, mount: false))).sorted()
            }
            slot.view = Self.under(slot.settings, try slot.island.make(Seed(slot.seed), emitter(for: name)))
            slot.show()
            return try await settled(slot, seq: seq)
        case "input":
            guard let slot = slots[key] else { throw Contradicted("input for '\(name)', which is not mounted") }
            let action = msg["action"] as? String ?? ""
            guard action == "tap" else {
                throw Contradicted("the iOS renderer answers settled taps only, not '\(action)': its frames are the oracle's, not a live phone")
            }
            try Semantics.tap(in: slot, node: msg["node"] as? Int, text: msg["text"] as? String)
            return try await settled(slot, seq: seq)
        case "app":
            // A whole app on the lagoon's phone screen (`nativeApp`), as the Android renderer answers it.
            return try await app(conn: conn, msg, seq: seq)
        case "unmount":
            if let slot = slots.removeValue(forKey: key) { remove(slot) }
            return ["type": "settled", "seq": seq, "slot": name, "unmounted": true]
        case "shutdown":
            exit(0)
        default:
            throw Contradicted("the iOS renderer does not answer '\(type)': it renders settled frames of islands, screens and apps (display, mount, keys, input tap, app, unmount)")
        }
    }

    /// The knobs applied in the app, and those it leaves unapplied. The clipboard knob (Android's name, a
    /// string or null) is the general pasteboard's text; a mount without it finds the pasteboard empty, as
    /// a fresh Simulator's, whatever an earlier mount left there. Permissions are set from outside.
    static func apply(_ knobs: [String: Any]?, mount: Bool) -> [String] {
        if let knobs, knobs.keys.contains("clipboard") {
            if let text = knobs["clipboard"] as? String { UIPasteboard.general.string = text } else { UIPasteboard.general.items = [] }
        } else if mount {
            UIPasteboard.general.items = []
        }
        // Permissions, when the device already answers them as asked (DevicePermissions).
        return (knobs ?? [:]).filter { name, value in name != "clipboard" && !(name == "permissions" && DevicePermissions.hold(value)) }
            .map(\.key).sorted()
    }

    /// The view under the phone's settings, as SwiftUI reads them from the device (the slot's traits,
    /// `Slot.attach`, say the same to UIKit): nothing changes without settings.
    static func under(_ settings: Settings?, _ view: AnyView) -> AnyView {
        guard let settings else { return view }
        var out = view
        if let scheme = settings.colorScheme { out = AnyView(out.environment(\.colorScheme, scheme == "dark" ? .dark : .light)) }
        if let size = settings.dynamicTypeSize, let i = Settings.sizes.firstIndex(of: size) { out = AnyView(out.dynamicTypeSize(DynamicTypeSize.allCases[i])) }
        if let direction = settings.layoutDirection { out = AnyView(out.environment(\.layoutDirection, direction == "rightToLeft" ? .rightToLeft : .leftToRight)) }
        if let locale = settings.locale { out = AnyView(out.environment(\.locale, Locale(identifier: locale))) }
        return out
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
        screen.attach(to: stage)
        screens[id] = screen
        return screen
    }

    func remove(_ slot: Slot) {
        if let screen = slot.screen, let place = slot.place {
            screen.model.views[place] = nil
            if !slots.values.contains(where: { $0.screen === screen }) {
                screen.detach()
                screens[screen.id] = nil
            }
        } else {
            slot.detach()
        }
    }

    func emitter(for slot: String) -> MotuEmit {
        { [weak self] name, args in
            guard let self, let current = self.current else { return } // called outside a request: nobody to tell
            current.send(Nrp.event(seq: current.seq, slot: slot, name: name, detail: args))
        }
    }

    // ------------------------------------------------------------------------------- settling

    /// Whether `layer` or any layer under it has an animation running. A frozen layer (speed 0:
    /// an activity indicator, below) and everything under it is still.
    private static func animating(_ layer: CALayer) -> Bool {
        if layer.speed == 0 { return false }
        if let keys = layer.animationKeys(), !keys.isEmpty { return true }
        return layer.sublayers?.contains { animating($0) } ?? false
    }

    /// UIKit's activity indicator turns for as long as it is shown, so a frame would catch it wherever
    /// it happened to be and no two captures would agree. It is frozen: its layer's clock stopped
    /// (speed 0, time 0), so it draws its spokes as they stand before any turn, in every capture.
    private static func freezeIndicators(_ view: UIView) {
        if view is UIActivityIndicatorView, view.layer.speed != 0 {
            view.layer.speed = 0
            view.layer.timeOffset = 0
        }
        for subview in view.subviews { freezeIndicators(subview) }
    }

    /// Where every layer under `layer` is drawn and how opaque: what SwiftUI moves itself, frame by
    /// frame, when it animates (a transition's slide changes no layer's animation keys).
    private static func geometry(_ layer: CALayer, into out: inout String) {
        let shown = layer.presentation() ?? layer
        out += "\(shown.frame)\(shown.opacity)\(shown.transform.m11),\(shown.transform.m41),\(shown.transform.m42);"
        for sublayer in layer.sublayers ?? [] { geometry(sublayer, into: &out) }
    }

    /// Waits until the slot's arrangement is still, then answers with its frame, its tree and what lies under them.
    func settled(_ slot: Slot, seq: Int) async throws -> Nrp.Message {
        let started = Date()
        let shown = slot.container
        for s in slots.values { s.host?.view.isHidden = true }
        for s in screens.values { s.host.view.isHidden = true }
        shown.isHidden = false
        stage.view.bringSubviewToFront(shown)
        var last = ""
        var same = 0
        // Still = the same size, the same places, the same tree and every layer where it was, on three
        // looks 50 ms apart, and no layer animating. Two seconds at most: an endless animation
        // settles on whatever it shows then.
        for _ in 0..<40 {
            if let screen = slot.screen { screen.fit(stage.view.bounds) } else { slot.fit(stage.view.bounds) }
            Self.freezeIndicators(shown)
            try? await Task.sleep(nanoseconds: 50_000_000)
            let places = slot.screen.map { "\($0.model.frames)" } ?? ""
            var layers = ""
            Self.geometry(shown.layer, into: &layers)
            let look = "\(shown.bounds.size)|\(places)|\(layers)|" + Semantics.read(slot).text
            if look == last, !Self.animating(shown.layer) { same += 1 } else { same = 0; last = look }
            if same >= 2 { break }
        }
        let scale = stage.view.window?.screen.scale ?? UIScreen.main.scale
        let tree = Semantics.read(slot)
        slot.nodes = tree.nodes
        let png = Capture.png(shown, scale: scale)
        let size = shown.bounds.size
        let px = { (v: CGFloat) in Int((v * scale).rounded()) }
        var out: Nrp.Message = [
            "type": "settled", "seq": seq, "slot": slot.name,
            "png": png.base64EncodedString(),
            "pngSha256": SHA256.hash(data: png).map { String(format: "%02x", $0) }.joined(),
            "width": px(size.width), "height": px(size.height), "density": scale,
            "semantics": ["text": tree.text, "size": tree.size, "nodes": tree.nodes.map(\.json)],
            "ms": Int(Date().timeIntervalSince(started) * 1000),
            "inspect": ["v": 1, "views": Inspect.views(shown, scale: scale)],
        ]
        // SwiftUI's display list as it printed it while this frame settled (SWIFTUI_PRINT_TREE=1).
        if let printed = await PrintTree.take() { out["printTree"] = printed }
        if let screen = slot.screen {
            let rect = { (r: CGRect) in [px(r.minX), px(r.minY), px(r.width), px(r.height)] }
            out["screen"] = screen.root
            out["at"] = rect(slot.frame)
            var places: [String: Any] = [:]
            for (key, other) in slots where other.screen === screen { places[String(key.split(separator: "/", maxSplits: 1).last ?? "")] = rect(other.frame) }
            out["places"] = places
        }
        if !slot.unappliedKnobs.isEmpty { out["unappliedKnobs"] = slot.unappliedKnobs }
        return out
    }
}

/// What a screen's places show, and where they ended up (in the screen's coordinates).
final class PlaceModel: ObservableObject {
    @Published var views: [String: AnyView] = [:]
    var frames: [String: CGRect] = [:]
}

/// One place of a root: the island placed there, measured where it lands.
private struct PlaceView: View {
    @ObservedObject var model: PlaceModel
    let name: String

    var body: some View {
        (model.views[name] ?? AnyView(EmptyView()))
            .background(GeometryReader { proxy in
                let frame = proxy.frame(in: .named(Screen.space))
                Color.clear.task(id: frame) { model.frames[name] = frame }
            })
    }
}

/// A region's root, composed for one page: the app's arrangement at the device's size.
@MainActor
final class Screen {
    static let space = "motu-screen"
    let id: String
    let root: String
    let model = PlaceModel()
    let host: UIHostingController<AnyView>

    init(id: String, root: String, make: MotuRoot) {
        self.id = id
        self.root = root
        let model = self.model
        host = UIHostingController(rootView: AnyView(
            make.make { name in AnyView(PlaceView(model: model, name: name)) }.coordinateSpace(name: Screen.space)
        ))
    }

    func attach(to stage: UIViewController) {
        host.view.backgroundColor = .systemBackground
        stage.addChild(host)
        stage.view.addSubview(host.view)
        host.didMove(toParent: stage)
        fit(stage.view.bounds)
    }

    /// The whole device, as the app's screen is: its safe areas included.
    func fit(_ bounds: CGRect) {
        if host.view.frame != bounds { host.view.frame = bounds }
        host.view.setNeedsLayout()
        host.view.layoutIfNeeded()
    }

    func detach() {
        host.willMove(toParent: nil)
        host.view.removeFromSuperview()
        host.removeFromParent()
    }
}

/// One mounted island.
@MainActor
final class Slot {
    let name: String
    let target: String
    let island: MotuIsland
    var seed: [String: Any]
    /// The phone's settings it is drawn under, when not the device's own (the environment matrix).
    var settings: Settings?
    /// The `_device` knobs a request set, which this renderer did not apply (see DeviceKnobs).
    var unappliedKnobs: [String] = []
    var view = AnyView(EmptyView())
    /// In its own frame: its own hosting controller. In a screen: the screen, and the place it fills.
    var host: UIHostingController<AnyView>!
    var screen: Screen?
    var place: String?
    /// The tree as last answered: a tap names a node by its index in it.
    var nodes: [Semantics.Node] = []

    init(name: String, target: String, island: MotuIsland, seed: [String: Any]) {
        self.name = name
        self.target = target
        self.island = island
        self.seed = seed
    }

    /// Where the slot sits in what is captured (points): its own frame, or its place in the screen.
    var frame: CGRect {
        if let screen, let place { return screen.model.frames[place] ?? .zero }
        return host.view.bounds
    }

    /// The view the captured picture is of.
    var container: UIView {
        if let screen { return screen.host.view }
        return host.view
    }

    func attach(to stage: UIViewController) {
        host = UIHostingController(rootView: view)
        // An island in its own frame is drawn as itself, not under the status bar: no safe area around
        // it. A whole app is its window: the screen's safe areas are its own.
        if !island.fillsScreen { host.safeAreaRegions = [] }
        // Other settings than the device's: its traits, as Settings would set them (UIKit's backgrounds
        // and controls read these; SwiftUI the environment `Renderer.under` gives the view too).
        if let settings {
            if let scheme = settings.colorScheme { host.overrideUserInterfaceStyle = scheme == "dark" ? .dark : .light }
            if let category = settings.contentSizeCategory { host.traitOverrides.preferredContentSizeCategory = UIContentSizeCategory(rawValue: category) }
            if let direction = settings.layoutDirection { host.traitOverrides.layoutDirection = direction == "rightToLeft" ? .rightToLeft : .leftToRight }
        }
        host.view.backgroundColor = .systemBackground
        stage.addChild(host)
        stage.view.addSubview(host.view)
        host.didMove(toParent: stage)
        fit(stage.view.bounds)
    }

    /// The new view where it is shown.
    func show() {
        if let screen, let place { screen.model.views[place] = view } else { host.rootView = view }
    }

    /// The device's width, and the height the view asks for at that width; a whole app, the screen.
    func fit(_ bounds: CGRect) {
        if island.fillsScreen {
            if host.view.frame != bounds { host.view.frame = bounds }
            host.view.setNeedsLayout()
            host.view.layoutIfNeeded()
            return
        }
        let width = bounds.width
        let size = host.sizeThatFits(in: CGSize(width: width, height: .greatestFiniteMagnitude))
        let height = max(1, min(ceil(size.height), 20_000))
        if host.view.frame.size != CGSize(width: width, height: height) {
            host.view.frame = CGRect(x: 0, y: 0, width: width, height: height)
        }
        host.view.setNeedsLayout()
        host.view.layoutIfNeeded()
    }

    func detach() {
        host.willMove(toParent: nil)
        host.view.removeFromSuperview()
        host.removeFromParent()
    }
}

enum Capture {
    /// The view as drawn on screen, at the device's scale.
    @MainActor
    static func png(_ view: UIView, scale: CGFloat) -> Data {
        let format = UIGraphicsImageRendererFormat()
        format.scale = scale
        format.opaque = true
        let image = UIGraphicsImageRenderer(bounds: view.bounds, format: format).image { _ in
            view.drawHierarchy(in: view.bounds, afterScreenUpdates: true)
        }
        return image.pngData() ?? Data()
    }
}

/// The lab build's random stream (../../linux-renderer/Sources/MotuLab/lab_random.c), present only when
/// the lab dylib is inserted: restarted before each island is built.
enum LabRandom {
    private static let resetFunction: (@convention(c) () -> Void)? = {
        guard let symbol = dlsym(UnsafeMutableRawPointer(bitPattern: -2), "motu_lab_random_reset") else { return nil }
        return unsafeBitCast(symbol, to: (@convention(c) () -> Void).self)
    }()

    static func reset() { resetFunction?() }
}
