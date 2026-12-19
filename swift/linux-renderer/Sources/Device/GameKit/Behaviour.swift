// GameKit's stub, beyond its empty values (docs/proposals/ios-apple-stubs.md, kind B). By hand, beside
// the generated declarations: it answers what the `gameCenter` knob says and records what the app asked.
//
//   knobs  gameCenter.signedIn (Bool; absent: false, the Simulator's own: no Game Center account),
//          gameCenter.player (the signed-in player's name; absent: "Player")
//   records  sign-in asked, scores submitted, achievements reported
//
// Unverified against the oracle: the Simulator cannot be signed in to Game Center from outside it.
import AppleStubs
import Foundation
import UIKit

enum Behaviour {
    static var signedIn: Bool { Knobs.value("gameCenter.signedIn", default: false) }
    static var player: String { Knobs.value("gameCenter.player", default: "Player") }

    static func value(_ symbol: String, _ arguments: [Any]) -> Any? {
        switch symbol {
        case "GameKit.GKLocalPlayer.isAuthenticated":
            return signedIn
        case "GameKit.GKPlayer.alias", "GameKit.GKPlayer.displayName", "GameKit.GKBasePlayer.displayName":
            return signedIn ? player : ""
        case "GameKit.GKPlayer.gamePlayerID", "GameKit.GKPlayer.teamPlayerID", "GameKit.GKPlayer.playerID":
            return signedIn ? "G:\(player)" : ""
        default:
            return nil
        }
    }

    static func call(_ symbol: String, _ arguments: [Any]) {
        switch symbol {
        case "GameKit.GKLocalPlayer.authenticateHandler=":
            // Setting the handler starts authentication; GameKit calls it back on the main queue.
            Witnesses.record("gameCenter", signedIn ? "Signed in as \(player)" : "Sign-in asked: not signed in")
            guard let handler = Arguments.first(arguments, ((UIViewController?, (any Error)?) -> Void).self) else { return }
            let error: (any Error)? = signedIn ? nil : NSError(domain: "GKErrorDomain", code: GKError.Code.notAuthenticated.rawValue)
            Callback.later { handler(nil, error) }
        case let s where s.hasPrefix("GameKit.GKLeaderboard.submitScore("):
            let score = Arguments.get(arguments, 0, Int.self).map(String.init) ?? "?"
            let boards = Arguments.first(arguments, [String].self)?.joined(separator: ", ") ?? "?"
            Witnesses.record("gameCenter", "Score \(score) submitted to \(boards)", level: signedIn ? "info" : "warn")
            if let done = Arguments.first(arguments, (((any Error)?) -> Void).self) {
                let error: (any Error)? = signedIn ? nil : NSError(domain: "GKErrorDomain", code: GKError.Code.notAuthenticated.rawValue)
                Callback.later { done(error) }
            }
        case let s where s.hasPrefix("GameKit.GKAchievement.report("):
            let achievements = Arguments.first(arguments, [GKAchievement].self) ?? []
            let ids = achievements.map { "\($0.identifier) \(Int($0.percentComplete))%" }.joined(separator: ", ")
            Witnesses.record("gameCenter", "Achievements reported: \(ids)", level: signedIn ? "info" : "warn")
            if let done = Arguments.first(arguments, (((any Error)?) -> Void).self) {
                let error: (any Error)? = signedIn ? nil : NSError(domain: "GKErrorDomain", code: GKError.Code.notAuthenticated.rawValue)
                Callback.later { done(error) }
            }
        default:
            break
        }
    }
}
