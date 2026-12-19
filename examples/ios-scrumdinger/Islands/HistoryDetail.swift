// motu's, not the app's: the app's HistoryScreen, as DetailScreen pushes it. In a file of its own: it needs
// none of the app's store or routes, so the Linux host keeps it when those are left out. Nothing here draws
// anything.
import Models
import SwiftUI
@testable import Scrum

/// HistoryScreen, as DetailScreen pushes it for one meeting of a scrum's history.
struct HistoryDetail: View {
    let history: History

    var body: some View {
        NavigationStack { HistoryScreen(history) }.id(history)
    }
}
