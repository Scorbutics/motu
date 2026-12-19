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

/// The app's environment, as AppScene sets it on a simulator, holding `scrums`.
/// Its state is made from `scrums` once, as the app makes its store once; a screen given other scrums is
/// another screen (`.id`), so a lagoon that hands an island its values after mounting it shows them.
struct AppEnvironment: ViewModifier {
    let scrums: [DailyScrum]
    @State private var storage: DataStorage<DailyScrum>
    @State private var path = DataStorage<ScrumRoute>()
    private let fileService: MockFileService

    init(scrums: [DailyScrum]) {
        self.scrums = scrums
        _storage = State(initialValue: DataStorage(initialObjects: scrums))
        let fileService = MockFileService()
        try? fileService.save(scrums, forKey: .dailyScrumsKey)
        self.fileService = fileService
    }

    func body(content: Content) -> some View {
        content
            .environment(storage)
            .environment(path)
            .environment(\.fileService, fileService)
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

/// HistoryScreen, as DetailScreen pushes it for one meeting of a scrum's history.
struct HistoryDetail: View {
    let history: History

    var body: some View {
        NavigationStack { HistoryScreen(history) }.id(history)
    }
}

/// EditScreen, the sheet DetailScreen presents for `scrum`.
struct Edit: View {
    let scrum: DailyScrum

    var body: some View {
        EditScreen(scrum).modifier(AppEnvironment(scrums: [scrum])).id(scrum)
    }
}

/// AddScreen, the sheet ScrumScreen presents for a new scrum.
struct Add: View {
    var body: some View {
        AddScreen().modifier(AppEnvironment(scrums: []))
    }
}
