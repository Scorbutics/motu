import AppleStubs
import AVFAudio

extension CHHapticEngine {
    /// The session is not used: there are no haptics, and no sound of theirs.
    public convenience init(audioSession: AVAudioSession?) throws { try self.init() }
}
