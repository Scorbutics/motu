// UserNotifications' stub, beyond its empty values (docs/proposals/ios-apple-stubs.md, kind B).
//
//   knobs  permissions.notifications ("granted", "denied", "notDetermined"; absent: notDetermined,
//          the Simulator's own for an app that never asked) — Android's permission name
//   records  authorization asked (and answered), notifications scheduled and removed
//
// The oracle can set this knob on the Simulator (simctl privacy); until it does, unverified.
import AppleStubs
import Foundation

enum Behaviour {
    static let center = UNUserNotificationCenter()

    static var status: UNAuthorizationStatus {
        switch Permission.state("notifications") {
        case "granted": .authorized
        case "denied": .denied
        default: .notDetermined
        }
    }

    static func value(_ symbol: String, _ arguments: [Any]) -> Any? {
        switch symbol {
        case "UserNotifications.UNUserNotificationCenter.current()":
            return center
        case "UserNotifications.UNUserNotificationCenter.requestAuthorization(options:)":
            asked()
            return status == .authorized
        case "UserNotifications.UNUserNotificationCenter.notificationSettings()":
            return settings()
        case "UserNotifications.UNNotificationSettings.authorizationStatus":
            return status
        default:
            return nil
        }
    }

    static func settings() -> UNNotificationSettings { UNNotificationSettings() }

    static func asked() {
        let answer = status
        Witnesses.record("notifications", "Permission asked: \(answer == .authorized ? "granted" : answer == .denied ? "denied" : "not determined (the system's dialog)")")
    }

    static func call(_ symbol: String, _ arguments: [Any]) {
        switch symbol {
        case "UserNotifications.UNUserNotificationCenter.requestAuthorization(options:completionHandler:)":
            asked()
            let granted = status == .authorized
            if let done = Arguments.first(arguments, ((Bool, (any Error)?) -> Void).self) { Callback.later { done(granted, nil) } }
        case "UserNotifications.UNUserNotificationCenter.getNotificationSettings(completionHandler:)":
            if let done = Arguments.first(arguments, ((UNNotificationSettings) -> Void).self) { Callback.later { done(settings()) } }
        case "UserNotifications.UNUserNotificationCenter.add(_:withCompletionHandler:)", "UserNotifications.UNUserNotificationCenter.add(_:)":
            let request = Arguments.first(arguments, UNNotificationRequest.self)
            Witnesses.record("notifications", "Notification scheduled: \(request?.content.title ?? "?") (\(request?.identifier ?? "?"))", level: status == .authorized ? "info" : "warn")
            if let done = Arguments.first(arguments, (((any Error)?) -> Void).self) { Callback.later { done(nil) } }
        case "UserNotifications.UNUserNotificationCenter.removePendingNotificationRequests(withIdentifiers:)":
            Witnesses.record("notifications", "Scheduled notifications removed: \((Arguments.first(arguments, [String].self) ?? []).joined(separator: ", "))")
        case "UserNotifications.UNUserNotificationCenter.removeAllPendingNotificationRequests()":
            Witnesses.record("notifications", "All scheduled notifications removed")
        default:
            break
        }
    }
}
