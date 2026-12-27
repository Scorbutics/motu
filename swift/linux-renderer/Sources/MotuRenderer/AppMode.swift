import AppleStubs
import Foundation
import MotuLab
import MotuProtocol
@_spi(Headless) import OpenSwiftUI
import UIKit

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
            // (Or what is already answered on this one: a permission the app asks for as it opens.)
            if let set = msg["device"] as? [String: Any] { Knobs.set(set) }
            _ = Witnesses.take()
            motu_lab_random_reset()
            MainActor.assumeIsolated {
                _HeadlessNavigation.reset()
                _HeadlessTextInput.reset()
                _HeadlessTextInput.showsKeyboard = true
                _HeadlessTextInput.onChange = { isUp in
                    UIKitResponding.keyboard(isUp ? _HeadlessTextInput.keyboardHeight : 0, in: CGSize(width: Device.width, height: Device.height))
                }
            }
            let slot = Slot(name: Self.appSlot, target: entry, island: registry[entry]!, seed: [:])
            slot.touches = true
            slot.view = try slot.island.make(Seed([:]), emitter(for: Self.appSlot))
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
        case "type":
            // A whole text at once, into the field `into` names (or `node`): what a keyboard would leave there.
            try type(msg["text"] as? String ?? "", try running(key), node: msg["node"] as? Int, into: msg["into"] as? String)
            if let live, live.key == key { live.forceFrame(whole: false) }
        case "swipe":
            // A finger down the middle of the screen, from its top: what puts a sheet away.
            try swipeDown(try running(key))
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
            // The keyboard: `text` typed into the field that is edited, or a `key` of it (enter, backspace).
            let typed = try MainActor.assumeIsolated {
                guard _HeadlessTextInput.isEditing else { throw Contradicted("no field is edited: tap one first") }
                if let text = msg["text"] as? String { return _HeadlessTextInput.insert(text) }
                switch msg["key"] as? String ?? "" {
                case "enter", "Enter", "return": return _HeadlessTextInput.submit()
                case "backspace", "Backspace", "delete": return _HeadlessTextInput.deleteBackward()
                case let key where key.count == 1: return _HeadlessTextInput.insert(key)
                case let key: throw Contradicted("no key '\(key)': a character, enter or backspace")
                }
            }
            _ = typed
            if let live, live.key == key { live.forceFrame(whole: false) }
        default:
            throw Contradicted("app action '\(action)': one of launch, tap, type, swipe, pointer, back, answer, device, state")
        }
        let slot = try running(key)
        // `play`: the app runs for that many seconds before it is answered for, as on a device (what it
        // posts to the main queue, a `.task`, a timer): a page not live would never run any of it.
        if let seconds = msg["play"] as? Double, live?.key != key { play(slot, seconds: min(seconds, 10)) }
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

    private func play(_ slot: Slot, seconds: Double) {
        slot.compose()
        var last = Date()
        let end = last.addingTimeInterval(seconds)
        while last < end {
            _ = RunLoop.main.run(mode: .default, before: Date(timeIntervalSinceNow: 1.0 / 60))
            let now = Date()
            _ = slot.render(live: now.timeIntervalSince(last))
            last = now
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
