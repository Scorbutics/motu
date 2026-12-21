import MotuProtocol
import SwiftUI
import UIKit

/// An app screen (`nativeApp({ platform: 'ios', activity })`, NRP `app`): the island that IS the app
/// (`MotuIsland(app:)`) launched alone in the Simulator's window, its safe areas included, answered as
/// the Android renderer answers an app: the frame and its readable nodes, and around them the app's
/// place on the device (`activity`, `title`, `stack`) and what it asked of the device (`happened`).
///
/// The frames are the oracle's, settled: a tap is the node's own action, Back pops the navigation
/// controller a link pushed on (iOS's back gesture), and the live finger is the Linux renderer's (this
/// one answers settled requests only).
extension Renderer {
    static let appSlot = "app"

    func app(conn: Int, _ msg: Nrp.Message, seq: Int) async throws -> Nrp.Message {
        let key = "\(conn)/\(Self.appSlot)"
        let action = msg["action"] as? String ?? ""
        switch action {
        case "launch":
            let target = try appEntry(msg["activity"] as? String)
            if let old = slots.removeValue(forKey: key) { remove(old) }
            LabRandom.reset()
            let island = registry[target]!
            let slot = Slot(name: Self.appSlot, target: target, island: island, seed: [:])
            slot.view = try island.make(Seed([:]), emitter(for: Self.appSlot))
            slot.attach(to: stage)
            slots[key] = slot
        case "state", "answer":
            // `answer`: no system sheet is shown over the app by the lab.
            _ = try running(key)
        case "tap":
            try Semantics.tap(in: try running(key), node: msg["node"] as? Int, text: msg["text"] as? String)
        case "back":
            if let navigation = Self.pushed(under: try running(key).host) {
                navigation.popViewController(animated: false)
            }
        case "device":
            _ = try running(key)
            if let set = msg["set"] as? [String: Any] { _ = Self.apply(set, mount: false) }
        case "pointer", "key", "text":
            throw Contradicted("the iOS renderer answers settled requests (a tap, Back), not '\(action)': the live finger is the Linux renderer's")
        default:
            throw Contradicted("app action '\(action)': one of launch, tap, back, answer, device, state")
        }
        let slot = try running(key)
        var out = try await settled(slot, seq: seq)
        out["slot"] = Self.appSlot
        out["activity"] = slot.target
        out["title"] = String(slot.target.split(separator: ".").first ?? Substring(slot.target))
        out["stack"] = [slot.target]
        out["happened"] = [[String: Any]]()
        return out
    }

    private func running(_ key: String) throws -> Slot {
        guard let slot = slots[key] else { throw Contradicted("the app is not running: send app launch first") }
        return slot
    }

    /// The deepest navigation controller under `controller` with a view pushed on its root.
    private static func pushed(under controller: UIViewController?) -> UINavigationController? {
        guard let controller else { return nil }
        for child in controller.children {
            if let found = pushed(under: child) { return found }
        }
        if let navigation = controller as? UINavigationController, navigation.viewControllers.count > 1 {
            return navigation
        }
        return nil
    }

    /// The island an app screen launches: the one it names, which must be a whole app; or, named by
    /// none, the host's only whole app.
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
