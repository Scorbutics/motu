// motu's, not the app's: the app's screens, each in what the app puts around it. ScrumdingerApp starts
// AppScene(content: ScrumScreen.init), which gives every screen the app's data store (DataStorage<DailyScrum>)
// and, off a device, the app's MockFileService; ScrumScreen adds the navigation path (DataStorage<ScrumRoute>)
// and pushes DetailScreen and HistoryScreen in its NavigationStack, presents AddScreen and EditScreen as
// sheets (each with its own NavigationStack). The scrums a screen shows are saved in the mock file service
// first, where the app's ScrumList loads them from. Nothing here draws anything.
import FileService
import Models
import Resources
import SwiftUI
@testable import Scrum

/// The app's environment with ScrumScreen's navigation path (DataStorage<ScrumRoute>) added, for the screens
/// that navigate (AppData.swift has the rest).
struct AppEnvironment: ViewModifier {
    let scrums: [DailyScrum]
    @State private var path = DataStorage<ScrumRoute>()

    init(scrums: [DailyScrum]) {
        self.scrums = scrums
    }

    func body(content: Content) -> some View {
        content
            .environment(path)
            .modifier(AppData(scrums: scrums))
    }
}

/// The app as it starts: ScrumScreen (the scrum list in its NavigationStack), `scrums` saved.
struct Scrums: View {
    var scrums: [DailyScrum] = []

    var body: some View {
        ScrumScreen().modifier(AppEnvironment(scrums: scrums)).id(scrums)
    }
}

/// DetailScreen, as ScrumScreen pushes it for `scrum`.
struct Detail: View {
    let scrum: DailyScrum

    var body: some View {
        NavigationStack { DetailScreen(scrum) }.modifier(AppEnvironment(scrums: [scrum])).id(scrum)
    }
}
