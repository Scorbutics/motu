// motu's, not the app's: the app's data around a screen, as AppScene sets it (the scrum store,
// DataStorage<DailyScrum>, and off a device the app's MockFileService, holding the scrums), and the two sheets
// that need only that: EditScreen and AddScreen. In a file of their own, apart from the navigation path
// (Screens.swift), so the Linux host keeps them when the app's routes are left out. Nothing here draws anything.
import FileService
import Models
import Resources
import SwiftUI
@testable import Scrum

/// The app's data, as AppScene sets it on a simulator, holding `scrums`.
/// Its state is made from `scrums` once, as the app makes its store once; a screen given other scrums is
/// another screen (`.id`), so a lagoon that hands an island its values after mounting it shows them.
struct AppData: ViewModifier {
    let scrums: [DailyScrum]
    @State private var storage: DataStorage<DailyScrum>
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
            .environment(\.fileService, fileService)
    }
}

/// EditScreen, the sheet DetailScreen presents for `scrum`.
struct Edit: View {
    let scrum: DailyScrum

    var body: some View {
        EditScreen(scrum).modifier(AppData(scrums: [scrum])).id(scrum)
    }
}

/// AddScreen, the sheet ScrumScreen presents for a new scrum.
struct Add: View {
    var body: some View {
        AddScreen().modifier(AppData(scrums: []))
    }
}
