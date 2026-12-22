// The lab's motion sampler, shared by the motion probes (NavigationMotionProbe, ScrollMotionProbe,
// AnimationCurvesProbe, SheetMotionProbe, BackSwipeProbe): how iOS moves views over time, which no frame at
// rest shows and, for UIKit's own transitions, no public curve gives as a value.
//
// A motion probe is still unless its seed says `run`: the regular capture, which opens every state once,
// draws it at rest and the same every time. Mounted with `run` (oracle/motion/run.mjs), it turns UIKit's
// animations on (the lab turns them off for every probe) and moves (pushes, presents, animates), or waits
// for the fingers the script sends (idb). A display link samples, each frame:
//   - every marker (a 24-point UIKit square in the probe): where its presentation layer is on screen, how
//     opaque, and its scale;
//   - the top presented view controller's view (a sheet, an alert): the same;
//   - a watched scroll view: its offset, and whether a finger holds it or it decelerates (and while it
//     holds it, how far the finger has moved), and the
//     velocity a finger left it with;
// and, as each phase begins, the Core Animation animations running in the window: key path, duration,
// timing function or spring parameters, from and to values. Outputs only: public API on the running app.
// When the seed's `round` changes the probe reports every line as its `onReport` event.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif
#if canImport(Darwin)
import UIKit
import UIKit.UIGestureRecognizerSubclass
import QuartzCore
#endif
import Foundation

/// Sends what the sampler saw as the probe's `onReport` event when its round changes.
struct MotionReport: ViewModifier {
    var round: Int
    var report: (String) -> Void

    func body(content: Content) -> some View {
        // Stopped first: what is still being sampled (a probe the fingers drive has no stop of its own,
        // capture 50748798611's BackSwipeProbe reported nothing) is flushed into the report.
        content.onChange(of: round) {
            Motion.stop()
            report(Motion.text)
        }
    }
}

#if canImport(Darwin)
enum Motion {
    /// Which run the scheduled steps belong to: a probe that leaves ends its run.
    @MainActor private static var generation = 0

    @MainActor static var text: String { MotionSampler.shared.lines.joined(separator: "\n") }

    /// A run starts: the sampler emptied, UIKit's animations on.
    @MainActor static func start() {
        generation += 1
        MotionSampler.shared.reset()
        UIView.setAnimationsEnabled(true)
    }

    /// `step` after `delay` seconds, unless the run ended first.
    @MainActor static func after(_ delay: Double, _ step: @escaping @MainActor () -> Void) {
        let run = generation
        DispatchQueue.main.asyncAfter(deadline: .now() + delay) {
            MainActor.assumeIsolated { if run == generation { step() } }
        }
    }

    /// The run ends: sampling stops, UIKit's animations off again as the lab keeps them.
    @MainActor static func stop() {
        generation += 1
        MotionSampler.shared.end()
        UIView.setAnimationsEnabled(false)
    }
}

/// A 24-point square whose UIKit view the sampler follows by its id.
struct MotionMarker: UIViewRepresentable {
    var id: String

    func makeUIView(context: Context) -> UIView {
        let view = UIView()
        view.backgroundColor = .systemOrange
        MotionSampler.shared.markers[id] = view
        return view
    }

    func updateUIView(_ view: UIView, context: Context) {
        MotionSampler.shared.markers[id] = view
    }

    func sizeThatFits(_ proposal: ProposedViewSize, uiView: UIView, context: Context) -> CGSize? {
        CGSize(width: 24, height: 24)
    }
}

@MainActor
final class MotionSampler: NSObject {
    static let shared = MotionSampler()

    var markers: [String: UIView] = [:]
    private(set) var lines: [String] = []
    private var link: CADisplayLink?
    private var phase = ""
    private var start: CFTimeInterval = 0
    private var ticks = 0
    private var samples: [String: [String]] = [:]
    /// Each frame of a phase, or only the frames where something moved (a phase a finger starts).
    private var changesOnly = false
    private var last = ""
    private var scroll: UIScrollView?
    private var drags = 0
    private var resting = 0
    private var witness: TouchWitness?

    func reset() {
        end()
        lines = []
        drags = 0
        scroll = nil
    }

    func log(_ line: String) {
        lines.append(line)
        print("MOTU_MOTION \(line)")
    }

    /// A phase: every frame from now, until the next phase or the end.
    func begin(_ name: String, changesOnly: Bool = false) {
        flush()
        phase = name
        self.changesOnly = changesOnly
        start = CACurrentMediaTime()
        ticks = 0
        samples = [:]
        last = ""
        if link == nil {
            let link = CADisplayLink(target: self, selector: #selector(tick(_:)))
            link.add(to: .main, forMode: .common)
            self.link = link
        }
    }

    /// The presented view controller's view, as it rests: every view under it, with what it draws
    /// (text and font, colours, corner radius) and where (on screen), one line each.
    func dumpPresented(_ label: String) {
        guard let root = window?.rootViewController else { return }
        var top = root
        while let presented = top.presentedViewController { top = presented }
        guard top !== root, let view = top.view else { log("\(label) presented: none"); return }
        log("\(label) presented \(type(of: top)) window \(Self.rect(view.window?.bounds ?? .zero)) safe \(Self.n(view.window?.safeAreaInsets.top ?? 0)),\(Self.n(view.window?.safeAreaInsets.bottom ?? 0))")
        var lines: [String] = []
        Self.tree(view, depth: 0, into: &lines)
        for line in lines.prefix(150) { log("\(label) view \(line)") }
        // Its ancestors, nearest first: the container that rounds and clips it (a sheet's corners).
        var ancestor = view.superview
        while let current = ancestor {
            let layer = current.layer
            log("\(label) up \(type(of: current)) \(Self.rect(current.convert(current.bounds, to: nil))) corner=\(Self.n(layer.cornerRadius)) curve=\(layer.cornerCurve.rawValue) masked=\(layer.maskedCorners.rawValue) clips=\(current.clipsToBounds || layer.masksToBounds)\(layer.mask.map { " mask=\(type(of: $0))" } ?? "")")
            ancestor = current.superview
        }
    }

    private static func tree(_ view: UIView, depth: Int, into out: inout [String]) {
        guard !view.isHidden, view.alpha > 0.01 else { return }
        var parts = [String(repeating: ".", count: depth) + "\(type(of: view))", rect(view.convert(view.bounds, to: nil))]
        if let label = view as? UILabel {
            parts.append("text=\"\(label.text ?? "")\" font=\(label.font.fontName),\(n(label.font.pointSize)) color=\(label.textColor.map { color($0.cgColor) } ?? "nil") align=\(label.textAlignment.rawValue) lines=\(label.numberOfLines)")
        }
        if let background = view.backgroundColor { parts.append("background=\(color(background.cgColor))") }
        if view.layer.cornerRadius > 0 { parts.append("corner=\(n(view.layer.cornerRadius)) curve=\(view.layer.cornerCurve.rawValue)") }
        if let effect = view as? UIVisualEffectView { parts.append("effect=\(effect.effect.map { "\(type(of: $0))" } ?? "nil")") }
        if view.layer.shadowOpacity > 0 { parts.append("shadow=\(n(view.layer.shadowOpacity)),\(n(view.layer.shadowRadius))") }
        out.append(parts.joined(separator: " "))
        for subview in view.subviews { tree(subview, depth: depth + 1, into: &out) }
    }

    func end() {
        flush()
        link?.invalidate()
        link = nil
        scroll?.panGestureRecognizer.removeTarget(self, action: #selector(pan(_:)))
    }

    /// Each drag of the scroll view the marker `id` is in: a phase from the finger's first move until the
    /// content rests.
    func watchScroll(under id: String) {
        var view = markers[id]?.superview
        while let current = view, !(current is UIScrollView) { view = current.superview }
        guard let scroll = view as? UIScrollView else { log("scroll: none found"); return }
        self.scroll = scroll
        scroll.panGestureRecognizer.addTarget(self, action: #selector(pan(_:)))
        let frame = scroll.convert(scroll.bounds, to: nil)
        log("scroll frame \(Self.rect(frame)) content \(Self.n(scroll.contentSize.width))x\(Self.n(scroll.contentSize.height)) deceleration \(scroll.decelerationRate.rawValue) bounces \(scroll.bounces)")
    }

    @objc private func pan(_ gesture: UIPanGestureRecognizer) {
        guard let scroll else { return }
        switch gesture.state {
        case .began:
            drags += 1
            begin("drag \(drags)")
            resting = 0
        case .ended, .cancelled:
            let v = gesture.velocity(in: scroll)
            log("drag \(drags) release t=\(String(format: "%.3f", CACurrentMediaTime() - start)) velocity \(Self.n(v.x)),\(Self.n(v.y)) offset \(Self.n(scroll.contentOffset.x)),\(Self.n(scroll.contentOffset.y))")
        default:
            break
        }
    }

    static func n(_ v: CGFloat) -> String { String(format: "%.2f", Double(v)) }
    static func n(_ v: Double) -> String { String(format: "%.3f", v) }
    static func n(_ v: Float) -> String { String(format: "%.3f", Double(v)) }
    static func rect(_ r: CGRect) -> String { "\(n(r.minX)),\(n(r.minY)),\(n(r.width)),\(n(r.height))" }

    /// Where a view is drawn now: its presentation layer's frame on screen, its opacity (with its
    /// ancestors') and its horizontal scale.
    private static func shown(_ view: UIView) -> String {
        let layer = view.layer.presentation() ?? view.layer
        let frame = layer.convert(layer.bounds, to: nil)
        var opacity = Double(layer.opacity)
        var up = layer.superlayer
        while let current = up { opacity *= Double(current.opacity); up = current.superlayer }
        return "\(n(frame.minX)),\(n(frame.minY)),\(n(frame.width)),\(n(frame.height)),\(String(format: "%.3f", opacity))"
    }

    private var window: UIWindow? {
        markers.values.first { $0.window != nil }?.window ?? scroll?.window
    }

    @objc private func tick(_ link: CADisplayLink) {
        guard !phase.isEmpty else { return }
        var now: [String: String] = [:]
        for id in markers.keys.sorted() {
            guard let view = markers[id], view.window != nil else { now[id] = "-"; continue }
            now[id] = Self.shown(view)
        }
        if let root = window?.rootViewController {
            var top = root
            while let presented = top.presentedViewController { top = presented }
            if top !== root, let view = top.view { now["presented \(type(of: top))"] = Self.shown(view) }
        }
        // The navigation controller a stack is shown by: its levels and its pop gesture's state (whether a
        // swipe from the edge began it, capture 50766778562's back swipe moved nothing).
        // Every touch on the window (capture 50779482068's swipes moved nothing: did a finger arrive?).
        if let window {
            if witness == nil || witness?.view !== window {
                let seen = TouchWitness(target: nil, action: nil)
                window.addGestureRecognizer(seen)
                witness = seen
            }
            now["touch"] = witness?.last ?? "-"
        }
        // The navigation controller the pushed marker is shown by (its responder chain), else the first
        // one under the root.
        let marked = markers["pushed"].flatMap { Self.navigation(responding: $0) }
        if let root = window?.rootViewController, let nav = marked ?? Self.navigation(in: root) {
            let frame = nav.view.convert(nav.view.bounds, to: nil)
            now["nav"] = "\(nav.viewControllers.count),\(nav.interactivePopGestureRecognizer?.state.rawValue ?? -1),\(marked == nil ? "first" : "marker"),\(Self.rect(frame))"
            witness?.watched = nav.interactivePopGestureRecognizer
            witness?.within = nav.view
        }
        if let scroll {
            now["scroll"] = "\(Self.n(scroll.contentOffset.y)),\(scroll.isTracking ? 1 : 0),\(scroll.isDecelerating ? 1 : 0)"
            // How far the finger has moved since the drag began (in the scroll view's own superview,
            // which does not move with the content): what the offset is to be set beside.
            if scroll.isTracking, let base = scroll.superview {
                now["finger"] = Self.n(scroll.panGestureRecognizer.translation(in: base).y)
            }
        }
        let look = now.keys.sorted().map { "\($0)=\(now[$0]!)" }.joined(separator: ";")
        if changesOnly, look == last { return }
        if changesOnly, last.isEmpty { last = look; start = CACurrentMediaTime(); return }
        last = look
        ticks += 1
        samples["t", default: []].append(String(format: "%.4f", link.timestamp - start))
        for (key, value) in now { samples[key, default: []].append(value) }
        // The animations, once they have begun (the frame after the change).
        if ticks == 2, let window {
            var found: [String] = []
            Self.animations(in: window.layer, into: &found)
            log("\(phase) animations \(found.count)")
            for line in found.prefix(60) { log("\(phase) anim \(line)") }
        }
        // A drag's phase ends once its content has rested for a quarter of a second.
        if let scroll, phase.hasPrefix("drag") {
            resting = (!scroll.isTracking && !scroll.isDecelerating) ? resting + 1 : 0
            if resting > 15 { flush() }
        }
    }

    private static func navigation(responding view: UIView) -> UINavigationController? {
        var next: UIResponder? = view
        while let r = next {
            if let nav = r as? UINavigationController { return nav }
            if let vc = r as? UIViewController, let nav = vc.navigationController { return nav }
            next = r.next
        }
        return nil
    }

    private static func navigation(in controller: UIViewController) -> UINavigationController? {
        if let nav = controller as? UINavigationController { return nav }
        for child in controller.children {
            if let nav = navigation(in: child) { return nav }
        }
        return nil
    }

    private func flush() {
        guard !phase.isEmpty else { return }
        if let times = samples["t"] { log("\(phase) t: " + times.joined(separator: " ")) }
        for key in samples.keys.sorted() where key != "t" {
            log("\(phase) \(key): " + samples[key]!.joined(separator: " "))
        }
        phase = ""
    }

    private static func transform(_ t: CATransform3D) -> String {
        "[\(n(t.m11)),\(n(t.m12)),\(n(t.m21)),\(n(t.m22)),\(n(t.m41)),\(n(t.m42))]"
    }

    private static func color(_ c: CGColor) -> String {
        let rgb = c.converted(to: CGColorSpace(name: CGColorSpace.sRGB)!, intent: .defaultIntent, options: nil) ?? c
        return "rgba(" + (rgb.components ?? []).map { n($0) }.joined(separator: ",") + ")"
    }

    /// An animation's from or to value, decoded: a transform as its scale and translation, a colour.
    private static func value(_ v: Any) -> String {
        if let value = v as? NSValue, String(cString: value.objCType).contains("CATransform3D") {
            return transform(value.caTransform3DValue)
        }
        let object = v as AnyObject
        if CFGetTypeID(object) == CGColor.typeID { return color(object as! CGColor) }
        return "\(v)".replacingOccurrences(of: "\n", with: " ")
    }

    private static func animations(in layer: CALayer, into out: inout [String]) {
        for key in layer.animationKeys() ?? [] {
            guard let animation = layer.animation(forKey: key) else { continue }
            var parts = ["\(type(of: layer))", rect(layer.frame)]
            if let property = animation as? CAPropertyAnimation { parts.append(property.keyPath ?? "?") }
            parts.append("\(type(of: animation)) d=\(n(animation.duration)) begin=\(n(animation.beginTime)) speed=\(n(animation.speed))")
            if let spring = animation as? CASpringAnimation {
                parts.append("mass=\(n(spring.mass)) k=\(n(spring.stiffness)) c=\(n(spring.damping)) v0=\(n(spring.initialVelocity)) settle=\(n(spring.settlingDuration))")
            }
            if let timing = animation.timingFunction {
                var points: [String] = []
                for index in 1 ... 2 {
                    var point = [Float](repeating: 0, count: 2)
                    timing.getControlPoint(at: index, values: &point)
                    points.append("\(n(point[0])),\(n(point[1]))")
                }
                parts.append("curve=" + points.joined(separator: " "))
            }
            if let basic = animation as? CABasicAnimation {
                let from = basic.fromValue.map { value($0) } ?? "nil"
                let to = basic.toValue.map { value($0) } ?? "nil"
                parts.append("from=\(from) to=\(to) additive=\(basic.isAdditive)")
            }
            // Where the layer is going (its model values): the end of an animation whose `to` is nil.
            parts.append("model opacity=\(n(layer.opacity)) background=\(layer.backgroundColor.map { color($0) } ?? "nil") transform=\(transform(layer.transform)) corner=\(n(layer.cornerRadius))")
            out.append(parts.joined(separator: " ").replacingOccurrences(of: "\n", with: " "))
        }
        for sublayer in layer.sublayers ?? [] { animations(in: sublayer, into: &out) }
    }
}

/// Sees every touch on the window and keeps where the last one is, never recognizing, cancelling or
/// delaying one: whether a script's finger reaches the app at all.
final class TouchWitness: UIGestureRecognizer, UIGestureRecognizerDelegate {
    private(set) var last = "-"
    /// The recognizer to look for among those a touch is delivered to (the navigation controller's pop).
    weak var watched: UIGestureRecognizer?
    weak var within: UIView?

    override init(target: Any?, action: Selector?) {
        super.init(target: target, action: action)
        cancelsTouchesInView = false
        delaysTouchesBegan = false
        delaysTouchesEnded = false
        delegate = self
    }

    private func note(_ touches: Set<UITouch>, _ phase: String) {
        guard let touch = touches.first else { return }
        let at = touch.location(in: view)
        // Where it lands (the hit view, inside the watched view or not) and whether the watched recognizer
        // is among those it is delivered to, and enabled.
        // The hit view and its ancestors up to the window, innermost first.
        var chain: [String] = []
        var up = touch.view
        while let v = up, chain.count < 12 { chain.append("\(type(of: v))"); up = v.superview }
        let hit = chain.joined(separator: "<")
        let inside = within.map { touch.view?.isDescendant(of: $0) == true ? "in" : "out" } ?? "?"
        let delivered = watched.map { w in (touch.gestureRecognizers ?? []).contains { $0 === w } ? "got" : "not" } ?? "?"
        let enabled = watched.map { $0.isEnabled ? "on" : "off" } ?? "?"
        last = "\(phase)@\(Int(at.x.rounded())),\(Int(at.y.rounded())),\(hit),\(inside),pop-\(delivered),\(enabled)"
    }

    override func touchesBegan(_ touches: Set<UITouch>, with event: UIEvent) { note(touches, "began") }
    override func touchesMoved(_ touches: Set<UITouch>, with event: UIEvent) { note(touches, "moved") }
    override func touchesEnded(_ touches: Set<UITouch>, with event: UIEvent) {
        note(touches, "ended")
        state = .failed
    }
    override func touchesCancelled(_ touches: Set<UITouch>, with event: UIEvent) {
        note(touches, "cancelled")
        state = .failed
    }

    func gestureRecognizer(_ g: UIGestureRecognizer, shouldRecognizeSimultaneouslyWith other: UIGestureRecognizer) -> Bool { true }
}
#else
/// On OpenSwiftUI nothing is sampled: the motion probes are measurements of iOS.
enum Motion {
    @MainActor static var text: String { "not sampled: the motion probes measure iOS" }
    @MainActor static func start() {}
    @MainActor static func after(_ delay: Double, _ step: @escaping @MainActor () -> Void) {}
    @MainActor static func stop() {}
}

/// A 24-point square (nothing samples it here).
struct MotionMarker: View {
    var id: String

    var body: some View { Color.orange.frame(width: 24, height: 24) }
}

@MainActor
final class MotionSampler {
    static let shared = MotionSampler()
    func begin(_ name: String, changesOnly: Bool = false) {}
    func end() {}
    func watchScroll(under id: String) {}
    func dumpPresented(_ label: String) {}
    func log(_ line: String) {}
}
#endif
