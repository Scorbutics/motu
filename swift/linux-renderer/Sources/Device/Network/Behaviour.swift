// Network's stub, beyond its empty values (docs/proposals/ios-apple-stubs.md, kind B): the path monitor,
// as an app uses it to know whether the device is online. Connections are not made.
//
//   knobs    network.status ("satisfied", "unsatisfied"; absent: satisfied, a device that is online);
//            SystemConfiguration's reachability follows it too
//
// Unverified against the oracle: no capture reads a path.
import AppleAdditions
import AppleStubs
import Foundation

enum Behaviour {
    static func value(_ symbol: String, _ arguments: [Any]) -> Any? {
        switch symbol {
        case "Network.NWPathMonitor.currentPath": path
        case "Network.NWEndpoint.Host.init(stringLiteral:)", "Network.NWEndpoint.Host.init(_:)": (arguments.first as? String).map { NWEndpoint.Host.name($0, nil) }
        case "Network.NWEndpoint.Host.debugDescription": if case let .name(name, _)? = arguments.first as? NWEndpoint.Host { name } else { nil }
        default: nil
        }
    }

    static func call(_ symbol: String, _ arguments: [Any]) {
        guard symbol == "Network.NWPathMonitor.start(queue:)", let monitor = Arguments.get(arguments, 0, NWPathMonitor.self) else { return }
        let queue = Arguments.get(arguments, 1, DispatchQueue.self) ?? .main
        nonisolated(unsafe) let started = monitor
        // The path as it is, told once the monitor has started.
        queue.async { started.pathUpdateHandler?(path) }
    }

    private static var path: NWPath {
        var path = NWPath()
        path.status = Knobs.value("network.status", default: "satisfied") == "satisfied" ? .satisfied : .unsatisfied
        return path
    }
}
