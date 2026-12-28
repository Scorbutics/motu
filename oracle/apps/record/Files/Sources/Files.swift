// What iOS shows an app's user who picks a file or saves one: 121 of 707 apps ask for the first (docs/ios-app-survey.md).
// Last, whether a row that can be moved is lifted by a press where its list is not being edited.
import SwiftUI
import UniformTypeIdentifiers

@main
struct FilesApp: App {
    init() {
        let folder = FileManager.default.urls(for: .documentDirectory, in: .userDomainMask)[0]
        try? FileManager.default.createDirectory(at: folder.appendingPathComponent("Letters"), withIntermediateDirectories: true)
        for name in ["Apples.txt", "Boats.json", "Letters/Clara.txt"] {
            try? Data("Some words".utf8).write(to: folder.appendingPathComponent(name))
        }
    }

    var body: some Scene { WindowGroup { Asks() } }
}

struct Words: FileDocument {
    static let readableContentTypes: [UTType] = [.plainText]
    var words = "Saved words"
    init() {}
    init(configuration: ReadConfiguration) throws { words = String(decoding: configuration.file.regularFileContents ?? Data(), as: UTF8.self) }
    func fileWrapper(configuration: WriteConfiguration) throws -> FileWrapper { FileWrapper(regularFileWithContents: Data(words.utf8)) }
}

struct Asks: View {
    @State private var one = false
    @State private var many = false
    @State private var saves = false
    @State private var said = "nothing yet"
    @State private var names = ["Ash", "Beech", "Cedar", "Damson"]

    var body: some View {
        VStack(spacing: 30) {
            Text(said)
            Button("Pick one") { one = true }
                .fileImporter(isPresented: $one, allowedContentTypes: [.plainText]) { said = picked($0.map { [$0] }) }
            Button("Pick many") { many = true }
                .fileImporter(isPresented: $many, allowedContentTypes: [.item], allowsMultipleSelection: true) { said = picked($0) }
            Button("Save one") { saves = true }
                .fileExporter(isPresented: $saves, document: Words(), contentType: .plainText, defaultFilename: "Words") { said = picked($0.map { [$0] }) }
            List { ForEach(names, id: \.self) { Text($0) }.onMove { names.move(fromOffsets: $0, toOffset: $1); said = "moved" } }
        }
    }

    private func picked(_ result: Result<[URL], any Error>) -> String {
        switch result {
        case .success(let files): files.map(\.lastPathComponent).joined(separator: ", ")
        case .failure(let error): "failed: \(error.localizedDescription)"
        }
    }
}
