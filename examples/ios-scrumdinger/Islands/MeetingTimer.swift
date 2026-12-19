// motu's, not the app's (one wrapper per file, so the Linux host can leave one out without the others): the
// meeting screen's parts, which the app declares as plain structs made Views by an
// extension (so the registry cannot read them as views), each mounted with the values it takes. Nothing here
// draws anything: each body is the app's own view.
import Enumerations
import Models
import SwiftUI
@testable import Scrum

/// The app's MeetingTimerView: the speaker ring, one SpeakerArc per speaker done, the active speaker's name.
struct MeetingTimer: View {
    var activeSpeaker: DailyScrum.Attendee? = nil
    var speakers: [DailyScrum.Attendee] = []
    /// The scrum's theme (`theme` is the name of the lagoon element's own skin, so not an input's).
    var scrumTheme: Theme = .yellow
    var isRecording: Bool = false

    var body: some View {
        MeetingTimerView(activeSpeaker: activeSpeaker, speakers: speakers, theme: scrumTheme, isRecording: isRecording)
    }
}
