import AppleStubs
import Foundation
import MotuLab
import MotuProtocol
@_spi(Headless) import OpenSwiftUI

/// The APP on the phone screen (NRP `app`, the lagoon's `nativeApp`): the whole app as a person meets it,
/// in the same virtual phone the Android renderer's app runs in. Its entry is an island that IS the app
/// (`MotuIsland(app:)`: what the app's own `body` puts in its first window), drawn on the whole screen,
/// safe areas included, and made to take the finger: live, a touch goes to the app's gestures (a tap, a
/// drag, a swipe), not to an accessibility action.
///
/// Answers as the Android renderer's AppMode does: the frame and the app's readable nodes, and around
/// them the app's place on the device (`activity`, `title`, `stack`) and what it asked of the device
/// (`happened`, `device`). What iOS has no counterpart for here is not invented: there is one window,
/// so the stack is the app; Back is iOS's back gesture (an edge swipe): it pops the view a navigation
/// link pushed last, and changes nothing where none is pushed.
extension Renderer {
    static let appSlot = "app"

    func app(_ msg: Nrp.Message, conn: Int, seq: Int) throws -> Nrp.Message {
        let key = "\(conn)/\(Self.appSlot)"
        let action = msg["action"] as? String ?? ""
        switch action {
        case "launch":
            let entry = try appEntry(msg["activity"] as? String)
            if let old = slots.removeValue(forKey: key) { remove(old) }
            // A launch is a fresh install: the device's knobs back to its own, nothing witnessed yet, the
            // lab's random stream from its seed.
            Knobs.reset()
            _ = Witnesses.take()
            motu_lab_random_reset()
            MainActor.assumeIsolated {
                _HeadlessNavigation.reset()
                Keyboard.attach()
            }
            let slot = Slot(name: Self.appSlot, target: entry, island: registry[entry]!, seed: [:])
            slot.touches = true
            // An app reads the device's size classes (a sheet is a page on a phone, a card on an iPad).
            slot.view = AnyView(try slot.island.make(Seed([:]), emitter(for: Self.appSlot))
                .environment(\.horizontalSizeClass, Device.sizeClasses.0)
                .environment(\.verticalSizeClass, Device.sizeClasses.1))
            slots[key] = slot
            if let live, live.key == key { live.forceFrame() }
        case "state", "answer":
            // `answer`: no system sheet is shown over an iOS app here.
            break
        case "back":
            if MainActor.assumeIsolated({ _HeadlessNavigation.back() }), let live, live.key == key { live.forceFrame() }
        case "tap":
            try tap(try running(key), node: msg["node"] as? Int, text: msg["text"] as? String)
            if let live, live.key == key { live.forceFrame(whole: false) }
        case "device":
            _ = try running(key)
            if let set = msg["set"] as? [String: Any] { Knobs.set(set) }
        case "pointer":
            // The finger, live (the page's `#finger` on an app screen): a touch on the app's gestures.
            guard let live, live.key == key else {
                throw Contradicted("a pointer is live input: turn the stream on first (NRP stream)")
            }
            let phase = msg["phase"] as? String ?? ""
            try pointer(msg, slot: try running(key), live: live)
            // Lifted: the app's state with it, as a lift answers on Android; otherwise the frames say it.
            guard phase == "up" else {
                return ["type": "settled", "seq": seq, "slot": Self.appSlot, "live": true, "phase": phase]
            }
        case "key", "text":
            // The page's keyboard on an app not live: what it types goes in, then the settled screen.
            _ = try running(key)
            try MainActor.assumeIsolated { try Keyboard.type(msg, action: action) }
            if let live, live.key == key { live.forceFrame(whole: false) }
        default:
            throw Contradicted("app action '\(action)': one of launch, tap, pointer, key, text, back, answer, device, state")
        }
        let slot = try running(key)
        if live?.key != key { quiesce(slot) }
        // `picture`: the screen as it is, in the reply (a page not live, or one that wants it now).
        // Live (the stream on this app): the state as it is, what the action set in motion (a lifted
        // finger's push, the phone's Back) left to the stream's frames rather than run to its end here.
        var out = settled(slot, seq: seq, pictured: msg["picture"] as? Bool ?? false, moving: live?.key == key)
        out["slot"] = Self.appSlot
        out["activity"] = slot.target
        out["title"] = String(slot.target.split(separator: ".").first ?? Substring(slot.target))
        out["stack"] = [slot.target]
        if out["happened"] == nil { out["happened"] = [[String: Any]]() }
        return out
    }

    /// The app left to run until it is quiet, before a settled screen of it is read: what its other threads
    /// hand the main queue (a database's answer, a `.task`'s next step) reaches its views, as it would by the
    /// time a person looks. Until nothing came for `calm` seconds; `longest` at most, for an app that never
    /// is (an animation that repeats, a ticking clock).
    private func quiesce(_ slot: Slot, calm: TimeInterval = 0.25, longest: TimeInterval = 1.5) {
        // The first render makes the view graph: what appears starts its work there.
        _ = slot.render()
        guard let engine = slot.renderer else { return }
        let started = Date()
        var moved = started, last = started
        while true {
            _ = RunLoop.main.run(mode: .default, before: Date(timeIntervalSinceNow: 0.005))
            let now = Date()
            if let next = engine.nextFrameIn, next <= now.timeIntervalSince(last) {
                _ = engine.renderFrame(after: now.timeIntervalSince(last))
                moved = now
            }
            last = now
            if now.timeIntervalSince(moved) > calm || now.timeIntervalSince(started) > longest { return }
            Thread.sleep(forTimeInterval: 0.002)
        }
    }

    private func running(_ key: String) throws -> Slot {
        guard let slot = slots[key] else { throw Contradicted("the app is not running: send app launch first") }
        return slot
    }

    /// The island an app screen launches: the one it names, which must be a whole app; or, named by none,
    /// the host's only whole app.
    private func appEntry(_ named: String?) throws -> String {
        let apps = registry.filter { $0.value.fillsScreen }.keys.sorted()
        if let named, !named.isEmpty, named != "launcher" {
            guard let island = registry[named] else {
                throw Contradicted("no island '\(named)' in the lagoon host's registry (its whole apps: \(apps.joined(separator: ", ")))")
            }
            guard island.fillsScreen else {
                throw Contradicted("'\(named)' is an island, not a whole app: an app screen launches one of \(apps.joined(separator: ", "))")
            }
            return named
        }
        guard apps.count == 1, let only = apps.first else {
            throw Contradicted(apps.isEmpty
                ? "the lagoon host has no whole app (an island made with MotuIsland(app:)) to launch"
                : "the lagoon host has \(apps.count) apps: the screen names one (nativeApp activity): \(apps.joined(separator: ", "))")
        }
        return only
    }
}
