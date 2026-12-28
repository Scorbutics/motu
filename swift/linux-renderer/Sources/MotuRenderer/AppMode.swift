import AppleStubs
import AppleAdditions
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
    func app(_ msg: Nrp.Message, conn: Int, seq: Int) throws -> Nrp.Message {
        let key = "\(conn)/\(Phone.appSlot)"
        let action = msg["action"] as? String ?? ""
        switch action {
        case "launch":
            let (entry, island) = try Phone.app(named: msg["activity"] as? String, in: registry)
            let start = try Phone.start(msg, of: entry, island)
            if let old = slots.removeValue(forKey: key) { remove(old) }
            Phone.reset()
            // (Or what is already answered on this one: a permission the app asks for as it opens.)
            if let set = msg["device"] as? [String: Any] { Knobs.set(set) }
            // A fresh install has no settings kept, as where the app was when it was left.
            if msg["fresh"] as? Bool == true {
                for key in UserDefaults.standard.dictionaryRepresentation().keys { UserDefaults.standard.removeObject(forKey: key) }
            }
            // The lab's random stream from its seed.
            motu_lab_random_reset()
            let slot = Slot(name: Phone.appSlot, target: entry, island: island, seed: [:])
            slot.touches = true
            slot.view = try Phone.view(of: island, from: start, emitter(for: Phone.appSlot))
            slots[key] = slot
            if let live, live.key == key { live.forceFrame() }
        case "state", "answer":
            // `answer`: no system sheet is shown over an iOS app here.
            break
        case "back":
            if MainActor.assumeIsolated({ _HeadlessNavigation.back() }), let live, live.key == key { live.forceFrame() }
        case "tap":
            try tap(try running(key), msg)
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
                return ["type": "settled", "seq": seq, "slot": Phone.appSlot, "live": true, "phase": phase]
            }
        case "key", "text":
            // The keyboard: what it types goes into the field that is edited.
            _ = try running(key)
            try MainActor.assumeIsolated {
                guard _HeadlessTextInput.isEditing else { throw Contradicted("no field is edited: tap one first") }
                try Keyboard.type(msg, action: action)
            }
            if let live, live.key == key { live.forceFrame(whole: false) }
        default:
            throw Contradicted("app action '\(action)': one of launch, tap, type, swipe, pointer, key, text, back, answer, device, state")
        }
        let slot = try running(key)
        MainActor.assumeIsolated { _ = KeyPathObservers.tellSettings() }
        // `play`: the app runs for that many seconds before it is answered for, as on a device (what it
        // posts to the main queue, a `.task`, a timer). Without it, until it is quiet.
        if live?.key != key {
            if let seconds = msg["play"] as? Double { play(slot, seconds: min(seconds, 10)) } else { quiesce(slot) }
        }
        // `picture`: the screen as it is, in the reply (a page not live, or one that wants it now).
        // Live (the stream on this app): the state as it is, what the action set in motion (a lifted
        // finger's push, the phone's Back) left to the stream's frames rather than run to its end here.
        return Phone.state(of: slot.target, in: settled(slot, seq: seq, pictured: msg["picture"] as? Bool ?? false, moving: live?.key == key))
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
            let isTold = MainActor.assumeIsolated { KeyPathObservers.tellSettings() }
            let now = Date()
            if isTold { moved = now }
            if let next = engine.nextFrameIn, next <= now.timeIntervalSince(last) {
                _ = engine.renderFrame(after: now.timeIntervalSince(last))
                moved = now
            }
            last = now
            if now.timeIntervalSince(moved) > calm || now.timeIntervalSince(started) > longest { return }
            Thread.sleep(forTimeInterval: 0.002)
        }
    }

    private func play(_ slot: Slot, seconds: Double) {
        slot.compose()
        var last = Date()
        let end = last.addingTimeInterval(seconds)
        while last < end {
            _ = RunLoop.main.run(mode: .default, before: Date(timeIntervalSinceNow: 1.0 / 60))
            MainActor.assumeIsolated { _ = KeyPathObservers.tellSettings() }
            let now = Date()
            _ = slot.render(live: now.timeIntervalSince(last))
            last = now
        }
    }

    private func running(_ key: String) throws -> Slot {
        guard let slot = slots[key] else { throw Contradicted("the app is not running: send app launch first") }
        return slot
    }
}
