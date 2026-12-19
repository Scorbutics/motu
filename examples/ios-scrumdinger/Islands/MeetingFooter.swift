// motu's, not the app's (one wrapper per file, so the Linux host can leave one out without the others): the
// meeting screen's parts, which the app declares as plain structs made Views by an
// extension (so the registry cannot read them as views), each mounted with the values it takes. Nothing here
// draws anything: each body is the app's own view.
import Enumerations
import Models
import SwiftUI
@testable import Scrum

/// The app's MeetingFooterView: which speaker of how many, and the skip button. `onSkip` reports the speaker
/// the skip moves to: the next attendee in order, as the app's MeetingScreen.skipAction moves its clock to that
/// speaker's turn (the button is not shown for the last speaker).
struct MeetingFooter: View {
    var activeSpeaker: DailyScrum.Attendee? = nil
    var speakers: [DailyScrum.Attendee] = []
    var onSkip: (DailyScrum.Attendee?) -> Void = { _ in }

    var body: some View {
        MeetingFooterView(activeSpeaker: activeSpeaker, speakers: speakers, skipAction: { onSkip(nextSpeaker) })
    }

    private var nextSpeaker: DailyScrum.Attendee? {
        guard let activeSpeaker, let index = speakers.firstIndex(of: activeSpeaker), index + 1 < speakers.count else { return nil }
        return speakers[index + 1]
    }
}
