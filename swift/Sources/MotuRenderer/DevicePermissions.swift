import AVFAudio
import Speech

/// The `permissions` knob (Android's name: a permission → "granted", "denied" or "notDetermined"), as the
/// device itself answers it. The renderer cannot grant a permission (the Simulator's privacy settings are
/// set from outside the app: `xcrun simctl privacy`, which oracle/coverage/record-cases.mjs runs before
/// it mounts); it can only ask the device. A knob the device answers as asked is applied, and the frame
/// is the oracle's for it; any other (a permission it cannot read, or not in the state asked) is not.
enum DevicePermissions {
    /// Whether the device holds every permission the knob asks, in the state it asks.
    static func hold(_ knob: Any?) -> Bool {
        guard let wanted = knob as? [String: Any], !wanted.isEmpty else { return false }
        return wanted.allSatisfy { name, state in Self.state(name).map { $0 == state as? String } ?? false }
    }

    /// The device's answer for a permission, in the knob's words; nil: one this renderer cannot read.
    static func state(_ name: String) -> String? {
        switch name {
        case "microphone":
            switch AVAudioApplication.shared.recordPermission {
            case .granted: return "granted"
            case .denied: return "denied"
            case .undetermined: return "notDetermined"
            @unknown default: return nil
            }
        case "speech":
            switch SFSpeechRecognizer.authorizationStatus() {
            case .authorized: return "granted"
            case .denied: return "denied"
            case .restricted: return "restricted"
            case .notDetermined: return "notDetermined"
            @unknown default: return nil
            }
        default:
            return nil
        }
    }
}
