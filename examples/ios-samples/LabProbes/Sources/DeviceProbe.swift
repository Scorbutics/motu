// The lab's device probe: not a sample. What the device's services answer an app, one row each, as an
// app asks them: the clipboard's text, the Game Center player, whether the hardware plays haptics, and
// the speech-recognition and microphone authorizations. Drawn under the device's own answers (a fresh Simulator's), and
// under each knob of oracle/knobs.json, which oracle/coverage/record-cases.mjs mounts it with: the
// iOS renderer applies those it can (the clipboard), the frames under the others are unverified. On
// Linux each answer is the generated stub's (docs/proposals/ios-apple-stubs.md, kind B).
import AVFAudio
import CoreHaptics
import GameKit
import Speech
import SwiftUI
import UIKit

struct DeviceProbe: View {
    var body: some View {
        let player = GKLocalPlayer.local
        VStack(alignment: .leading, spacing: 12) {
            row("clipboard", UIPasteboard.general.string ?? "empty")
            row("game center", player.isAuthenticated ? "signed in as \(player.displayName)" : "signed out")
            row("haptics", CHHapticEngine.capabilitiesForHardware().supportsHaptics ? "supported" : "unsupported")
            row("speech", Self.describe(SFSpeechRecognizer.authorizationStatus()))
            row("microphone", Self.describe(AVAudioSession.sharedInstance().recordPermission))
        }
        .padding()
    }

    private func row(_ name: String, _ value: String) -> some View {
        HStack { Text(name).bold(); Text(value) }
    }

    private static func describe(_ status: SFSpeechRecognizerAuthorizationStatus) -> String {
        switch status {
        case .authorized: return "authorized"
        case .denied: return "denied"
        case .restricted: return "restricted"
        case .notDetermined: return "not determined"
        @unknown default: return "unknown"
        }
    }

    private static func describe(_ permission: AVAudioSession.RecordPermission) -> String {
        switch permission {
        case .granted: return "granted"
        case .denied: return "denied"
        case .undetermined: return "not determined"
        @unknown default: return "unknown"
        }
    }
}
