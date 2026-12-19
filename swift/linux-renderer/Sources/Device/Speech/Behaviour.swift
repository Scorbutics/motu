// Speech's stub, beyond its empty values (docs/proposals/ios-apple-stubs.md, kind B).
//
//   knobs  permissions.speech ("granted", "denied", "notDetermined"; absent: notDetermined, the
//          Simulator's own), speech.transcript (what the recognizer hears; absent: nothing)
//   records  authorization asked, recognition started (and what it heard)
//
// Unverified against the oracle: the Simulator's recognizer cannot be fed from outside it.
import AppleStubs
import Foundation

enum Behaviour {
    static var status: SFSpeechRecognizerAuthorizationStatus {
        switch Permission.state("speech") {
        case "granted": .authorized
        case "denied": .denied
        default: .notDetermined
        }
    }

    static func value(_ symbol: String, _ arguments: [Any]) -> Any? {
        switch symbol {
        case "Speech.SFSpeechRecognizer.authorizationStatus()":
            return status
        case "Speech.SFSpeechRecognizer.isAvailable":
            return status == .authorized
        case "Speech.SFSpeechRecognizer.recognitionTask(with:resultHandler:)":
            let task = SFSpeechRecognitionTask()
            let transcript: String? = Knobs.value("speech.transcript") as? String
            Witnesses.record("speech", transcript.map { "Recognition started: heard \"\($0)\"" } ?? "Recognition started: heard nothing", level: status == .authorized ? "info" : "warn")
            if let transcript, status == .authorized, let handler = Arguments.first(arguments, ((SFSpeechRecognitionResult?, (any Error)?) -> Void).self) {
                let best = SFTranscription()
                best._stubValues.set("SFTranscription.formattedString", transcript)
                let result = SFSpeechRecognitionResult()
                result._stubValues.set("SFSpeechRecognitionResult.bestTranscription", best)
                result._stubValues.set("SFSpeechRecognitionResult.isFinal", true)
                Callback.later { handler(result, nil) }
            }
            return task
        default:
            return nil
        }
    }

    static func call(_ symbol: String, _ arguments: [Any]) {
        switch symbol {
        case "Speech.SFSpeechRecognizer.requestAuthorization(_:)":
            let answer = status
            Witnesses.record("speech", "Permission asked: \(answer == .authorized ? "granted" : answer == .denied ? "denied" : "not determined (the system's dialog)")")
            if let done = Arguments.first(arguments, ((SFSpeechRecognizerAuthorizationStatus) -> Void).self) { Callback.later { done(answer) } }
        default:
            break
        }
    }
}
