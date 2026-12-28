// What an app's live activities do here: they are its own, started, changed and ended as it says, and it is told so.
// There is no lock screen that shows one.
import AppleStubs
import Foundation

enum Behaviour {
    /// Every activity under way, whatever it is about.
    private final class UnderWay: @unchecked Sendable { let lock = NSLock(); var all: [Any] = [] }
    private static let underWay = UnderWay()

    static func value(_ symbol: String, _ arguments: [Any]) -> Any? {
        switch symbol {
        case "ActivityKit.ActivityAuthorizationInfo.areActivitiesEnabled": return true
        case "ActivityKit.Activity.activities": return underWay.lock.withLock { underWay.all }
        case let request where request.hasPrefix("ActivityKit.Activity.request("):
            guard let attributes = arguments.first as? any ActivityAttributes, arguments.count > 1 else { return nil }
            return start(attributes, arguments[1])
        default: return nil
        }
    }

    static func call(_ symbol: String, _ arguments: [Any]) {
        guard let activity = arguments.first as? any Changeable else { return }
        if symbol.hasPrefix("ActivityKit.Activity.update("), arguments.count > 1 { activity.change(arguments[1]) }
        if symbol.hasPrefix("ActivityKit.Activity.end(") {
            if arguments.count > 1 { activity.change(arguments[1]) }
            activity.end()
            underWay.lock.withLock { underWay.all.removeAll { ($0 as AnyObject) === activity } }
        }
    }

    private static func start<A: ActivityAttributes>(_ attributes: A, _ content: Any) -> Any {
        let activity = Activity<A>()
        activity._stubValues.set("Activity.id", UUID().uuidString)
        activity._stubValues.set("Activity.attributes", attributes)
        activity.change(content)
        underWay.lock.withLock { underWay.all.append(activity) }
        return activity
    }
}

private protocol Changeable: AnyObject {
    func change(_ content: Any)
    func end()
}

extension Activity: Changeable {
    fileprivate func change(_ content: Any) {
        let content = content as? ActivityContent<ContentState> ?? (content as? ContentState).map { ActivityContent(state: $0, staleDate: nil) }
        guard let content else { return }
        _stubValues.set("Activity.content", content)
        _stubValues.set("Activity.contentState", content.state)
    }

    fileprivate func end() { _stubValues.set("Activity.activityState", ActivityState.ended) }
}
