// AVFAudio's stub, beyond its empty values (docs/proposals/ios-apple-stubs.md, kind B): the audio
// session, the player and the speech synthesizer, as an app drives them. Linux plays no sound: what the
// app asked is recorded as witnesses, and the objects answer as they would after it.
//
//   knobs    permissions.microphone ("granted", "denied", "notDetermined"; absent: notDetermined, the
//            Simulator's own answer), the session's record permission
//   records  a record permission asked; the session's category and mode, its activation; a sound played, paused, stopped;
//            an utterance spoken
//
// Unverified against the oracle: the Simulator's session and players have no output the capture reads.
import AppleStubs
import Foundation

enum Behaviour {
    static func value(_ symbol: String, _ arguments: [Any]) -> Any? {
        switch symbol {
        case "AVFAudio.AVAudioSession.sharedInstance()":
            // One session per app, as iOS has it (a new mount is a fresh device: Knobs.reset).
            let session: AVAudioSession = Stub.statics.get("AVAudioSession.shared", "AVFAudio.AVAudioSession.sharedInstance()")
            return session
        case "AVFAudio.AVAudioSession.recordPermission":
            return recordPermission
        case "AVFAudio.AVAudioSession.category":
            // Before any setCategory: soloAmbient, AVAudioSession's documented default.
            return AVAudioSession.Category.soloAmbient
        case "AVFAudio.AVAudioPlayer.play()", "AVFAudio.AVAudioPlayer.play(atTime:)":
            guard let player = Arguments.get(arguments, 0, AVAudioPlayer.self) else { return false }
            player._stubValues.set("AVAudioPlayer.isPlaying", true)
            Witnesses.record("audio", "Played \(name(of: player))")
            return true
        case "AVFAudio.AVAudioPlayer.prepareToPlay()":
            return true
        case "AVFAudio.AVAudioPlayer.volume":
            return Float(1)
        case "AVFAudio.AVSpeechUtterance.rate":
            // AVSpeechUtteranceDefaultSpeechRate, as documented.
            return Float(0.5)
        default:
            return nil
        }
    }

    static func call(_ symbol: String, _ arguments: [Any]) {
        switch symbol {
        case "AVFAudio.AVAudioSession.requestRecordPermission(_:)":
            // Asked once decided, iOS answers at once; undecided, the system's dialog asks the person,
            // which a knob stands for: no answer until it is set.
            let answer = recordPermission
            Witnesses.record("microphone", "Permission asked: \(answer == .granted ? "granted" : answer == .denied ? "denied" : "not determined (the system's dialog)")")
            if answer != .undetermined, let done = Arguments.first(arguments, ((Bool) -> Void).self) { Callback.later { done(answer == .granted) } }
        case "AVFAudio.AVAudioSession.setCategory(_:)", "AVFAudio.AVAudioSession.setCategory(_:options:)",
             "AVFAudio.AVAudioSession.setCategory(_:mode:options:)", "AVFAudio.AVAudioSession.setCategory(_:mode:policy:options:)":
            guard let session = Arguments.get(arguments, 0, AVAudioSession.self),
                  let category = Arguments.get(arguments, 1, AVAudioSession.Category.self) else { return }
            session._stubValues.set("AVAudioSession.category", category)
            let mode = Arguments.first(Array(arguments.dropFirst(2)), AVAudioSession.Mode.self)
            Witnesses.record("audioSession", "Category \(category.rawValue)\(mode.map { ", mode \($0.rawValue)" } ?? "")")
        case "AVFAudio.AVAudioSession.setActive(_:options:)":
            guard let active = Arguments.get(arguments, 1, Bool.self) else { return }
            Witnesses.record("audioSession", active ? "Session activated" : "Session deactivated")
        case "AVFAudio.AVAudioPlayer.init(contentsOf:)":
            if let player = Arguments.get(arguments, 0, AVAudioPlayer.self), let url = Arguments.get(arguments, 1, URL.self) {
                player._stubValues.set("AVAudioPlayer.url", url)
            }
        case "AVFAudio.AVAudioPlayer.pause()", "AVFAudio.AVAudioPlayer.stop()":
            guard let player = Arguments.get(arguments, 0, AVAudioPlayer.self) else { return }
            player._stubValues.set("AVAudioPlayer.isPlaying", false)
            Witnesses.record("audio", "\(symbol.hasSuffix("pause()") ? "Paused" : "Stopped") \(name(of: player))")
        case "AVFAudio.AVSpeechUtterance.init(string:)":
            if let utterance = Arguments.get(arguments, 0, AVSpeechUtterance.self), let text = Arguments.get(arguments, 1, String.self) {
                utterance._stubValues.set("AVSpeechUtterance.speechString", text)
            }
        case "AVFAudio.AVSpeechSynthesizer.speak(_:)":
            let text = Arguments.get(arguments, 1, AVSpeechUtterance.self).flatMap { $0._stubValues.stored("AVSpeechUtterance.speechString") as? String }
            Witnesses.record("speech", "Spoke “\(text ?? "")”")
        default:
            break
        }
    }

    /// The file a player plays, by name.
    private static func name(of player: AVAudioPlayer) -> String {
        (player._stubValues.stored("AVAudioPlayer.url") as? URL)?.lastPathComponent ?? "a sound"
    }

    /// The microphone's authorization, as the `permissions.microphone` knob holds it.
    static var recordPermission: AVAudioSession.RecordPermission {
        switch Permission.state("microphone") {
        case "granted": return .granted
        case "denied": return .denied
        default: return .undetermined
        }
    }
}
