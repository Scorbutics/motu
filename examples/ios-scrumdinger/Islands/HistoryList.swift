// motu's, not the app's: the detail screen's sections, mounted through views of motu's. The app declares each
// @MainActor; built from a Swift 6 module by the Xcode the oracle runs, even their memberwise initialisers are
// main-actor isolated, which the registry (nonisolated code) may not call, and a body may. Nothing here draws
// anything: each body is the app's own view, with what it was given. (One wrapper per file, so the Linux
// host can leave one out without the others.)
import Enumerations
import Models
import SwiftUI
@testable import Scrum

/// The app's HistorySection: the scrum's past meetings, one row each, or "No meetings yet".
struct HistoryList: View {
    let history: [History]
    var onHistoryTap: (History) -> Void = { _ in }

    var body: some View {
        HistorySection(history: history, onHistoryTap: onHistoryTap)
    }
}
