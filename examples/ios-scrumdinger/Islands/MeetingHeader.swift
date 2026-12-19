// motu's, not the app's (one wrapper per file, so the Linux host can leave one out without the others): the
// meeting screen's parts, which the app declares as plain structs made Views by an
// extension (so the registry cannot read them as views), each mounted with the values it takes. Nothing here
// draws anything: each body is the app's own view.
import Enumerations
import Models
import SwiftUI
@testable import Scrum

/// The app's MeetingHeaderView: the progress bar, seconds elapsed and minutes remaining.
struct MeetingHeader: View {
    var secondsElapsed: TimeInterval = 0
    var secondsRemaining: TimeInterval = 0
    /// The scrum's theme (`theme` is the name of the lagoon element's own skin, so not an input's).
    var scrumTheme: Theme = .bubblegum

    var body: some View {
        MeetingHeaderView(secondsElapsed: secondsElapsed, secondsRemaining: secondsRemaining, theme: scrumTheme)
    }
}
