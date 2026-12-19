// motu's, not the app's: the app's ScrumCard, mounted through a view of motu's. The app declares ScrumCard
// @MainActor with an init of its own, which the registry (nonisolated code) may not call; a body may. Nothing
// here draws anything: the body is the app's own view.
import Models
import SwiftUI
@testable import Scrum

/// The app's ScrumCard(_:): a scrum's row in the list.
struct Card: View {
    let scrum: DailyScrum

    var body: some View {
        ScrumCard(scrum)
    }
}
