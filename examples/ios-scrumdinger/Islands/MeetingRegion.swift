// motu's, not the app's: the meeting region's ROOT and the host that composes it. MeetingScreen
// (upstream/Library/Sources/Scrum/Meeting/MeetingScreen+View.swift) puts MeetingHeaderView, MeetingTimerView and
// MeetingFooterView in a column on the scrum's theme, and takes no views from its caller; the region needs its
// three places as places. MeetingLayout is MeetingScreen's arrangement of them (its timer, speech and sounds
// left out), and MeetingHost is what MeetingScreen does with them: the footer's skip moves the speaker the
// timer shows. Nothing here draws anything the app does not.
import Enumerations
import Models
import Resources
import SwiftUI
@testable import Scrum

/// MeetingScreen's ARRANGEMENT only: header, timer and footer in a column, on the theme's colour.
struct MeetingLayout<Header: View, Timer: View, Footer: View>: View {
    var theme: Theme
    @ViewBuilder var header: () -> Header
    @ViewBuilder var timer: () -> Timer
    @ViewBuilder var footer: () -> Footer

    init(
        theme: Theme = .yellow,
        @ViewBuilder header: @escaping () -> Header,
        @ViewBuilder timer: @escaping () -> Timer,
        @ViewBuilder footer: @escaping () -> Footer
    ) {
        self.theme = theme
        self.header = header
        self.timer = timer
        self.footer = footer
    }

    var body: some View {
        VStack {
            header()
            timer()
            footer()
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity)
        .foregroundStyle(theme.accentColor)
        .background(theme.mainColor, in: .rect(cornerRadius: 16))
        .padding()
    }
}

/// A scrum's meeting as MeetingScreen runs it, as it starts: the first attendee speaking, the whole length to go.
struct MeetingHost: View {
    let scrum: DailyScrum
    @State private var activeSpeaker: DailyScrum.Attendee?

    init(scrum: DailyScrum) {
        self.scrum = scrum
        _activeSpeaker = State(initialValue: scrum.attendees.first)
    }

    var body: some View {
        MeetingLayout(theme: scrum.theme) {
            MeetingHeader(secondsElapsed: 0, secondsRemaining: scrum.length, scrumTheme: scrum.theme)
        } timer: {
            MeetingTimer(activeSpeaker: activeSpeaker, speakers: scrum.attendees, scrumTheme: scrum.theme)
        } footer: {
            MeetingFooter(activeSpeaker: activeSpeaker, speakers: scrum.attendees, onSkip: { activeSpeaker = $0 })
        }
    }
}
