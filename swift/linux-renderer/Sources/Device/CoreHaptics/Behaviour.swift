// CoreHaptics' stub, beyond its empty values (docs/proposals/ios-apple-stubs.md, kind B).
//
//   knobs  haptics.supported (Bool; absent: false, the Simulator's own: it has no haptic engine)
//   records  engines started and stopped, patterns played (their events)
//
// Unverified against the oracle beyond the default: the Simulator plays no haptics.
import AppleStubs
import Foundation

enum Behaviour {
    static var supported: Bool { Knobs.value("haptics.supported", default: false) }

    /// What the device can play, as `capabilitiesForHardware()` answers it.
    final class Capability: NSObject, CHHapticDeviceCapability {
        var supportsHaptics: Bool { Behaviour.supported }
        var supportsAudio: Bool { Behaviour.supported }
        func attributes(forEventParameter inParameter: CHHapticEvent.ParameterID, eventType type: CHHapticEvent.EventType) throws -> any CHHapticParameterAttributes { Attributes() }
        func attributes(forDynamicParameter inParameter: CHHapticDynamicParameter.ID) throws -> any CHHapticParameterAttributes { Attributes() }
    }

    final class Attributes: NSObject, CHHapticParameterAttributes {
        var minValue: Float { 0 }
        var maxValue: Float { 1 }
        var defaultValue: Float { 0 }
    }

    /// A player of one pattern: playing it is a witness.
    final class Player: NSObject, CHHapticAdvancedPatternPlayer {
        let events: Int
        init(events: Int) { self.events = events }
        func start(atTime time: TimeInterval) throws {
            Witnesses.record("haptics", "Pattern played (\(events) event(s))\(Behaviour.supported ? "" : ": no haptics on this device")")
        }
        func stop(atTime time: TimeInterval) throws {}
        func sendParameters(_ parameters: [CHHapticDynamicParameter], atTime time: TimeInterval) throws {}
        func scheduleParameterCurve(_ parameterCurve: CHHapticParameterCurve, atTime time: TimeInterval) throws {}
        func cancel() throws {}
        var isMuted = false
        func pause(atTime time: TimeInterval) throws {}
        func resume(atTime time: TimeInterval) throws {}
        func seek(toOffset offsetTime: TimeInterval) throws {}
        var loopEnabled = false
        var loopEnd: TimeInterval = 0
        var playbackRate: Float = 1
        var completionHandler: CHHapticAdvancedPatternPlayerCompletionHandler = { _ in }
    }

    static func value(_ symbol: String, _ arguments: [Any]) -> Any? {
        switch symbol {
        case "CoreHaptics.CHHapticEngine.capabilitiesForHardware()":
            return Capability()
        case "CoreHaptics.CHHapticEngine.makePlayer(with:)", "CoreHaptics.CHHapticEngine.makeAdvancedPlayer(with:)":
            return Player(events: Arguments.first(arguments, CHHapticPattern.self).map(events) ?? 0)
        default:
            return nil
        }
    }

    static func events(_ pattern: CHHapticPattern) -> Int {
        (pattern._stubValues.get("events", "CoreHaptics.CHHapticPattern.events") as [CHHapticEvent]).count
    }

    static func call(_ symbol: String, _ arguments: [Any]) {
        switch symbol {
        case "CoreHaptics.CHHapticPattern.init(events:parameters:)", "CoreHaptics.CHHapticPattern.init(events:parameterCurves:)":
            if let pattern = Arguments.get(arguments, 0, CHHapticPattern.self), let events = Arguments.get(arguments, 1, [CHHapticEvent].self) {
                pattern._stubValues.set("events", events)
            }
        case "CoreHaptics.CHHapticEngine.start()", "CoreHaptics.CHHapticEngine.start(completionHandler:)":
            Witnesses.record("haptics", supported ? "Engine started" : "Engine started: no haptics on this device", level: supported ? "info" : "warn")
            if let done = Arguments.first(arguments, (((any Error)?) -> Void).self) { Callback.later { done(nil) } }
        case "CoreHaptics.CHHapticEngine.stop()", "CoreHaptics.CHHapticEngine.stop(completionHandler:)":
            Witnesses.record("haptics", "Engine stopped")
            if let done = Arguments.first(arguments, (((any Error)?) -> Void).self) { Callback.later { done(nil) } }
        case "CoreHaptics.CHHapticEngine.playPattern(from:)":
            Witnesses.record("haptics", "Pattern played from a file\(supported ? "" : ": no haptics on this device")")
        default:
            break
        }
    }
}
