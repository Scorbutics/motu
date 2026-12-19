// The lab's SwiftData probe: not a sample. An in-memory container the probe fills with four notes, then
// what a view reads of it: a @Query sorted by title, a @Query filtered (open notes) and sorted by two
// keys, and a fetchCount through the environment's context. On Linux the store is motu's
// (docs/proposals/ios-coredata-swiftdata.md); the frame says whether it answers as SwiftData does.
import SwiftData
import SwiftUI

@Model final class ProbeNote {
    var title: String
    var priority: Int
    var done: Bool
    init(_ title: String, priority: Int, done: Bool = false) {
        self.title = title
        self.priority = priority
        self.done = done
    }
}

struct SwiftDataProbe: View {
    @State private var container = SwiftDataProbe.filled()

    @MainActor static func filled() -> ModelContainer {
        let container = try! ModelContainer(for: ProbeNote.self, configurations: ModelConfiguration(isStoredInMemoryOnly: true))
        for note in [ProbeNote("Water plants", priority: 1), ProbeNote("Book flights", priority: 3),
                     ProbeNote("Call Ana", priority: 2, done: true), ProbeNote("Fix bike", priority: 2)] {
            container.mainContext.insert(note)
        }
        return container
    }

    var body: some View {
        SwiftDataProbeNotes().modelContainer(container)
    }
}

struct SwiftDataProbeNotes: View {
    @Query(sort: \ProbeNote.title) private var notes: [ProbeNote]
    @Query(filter: #Predicate<ProbeNote> { !$0.done },
           sort: [SortDescriptor(\ProbeNote.priority, order: .reverse), SortDescriptor(\ProbeNote.title)])
    private var open: [ProbeNote]
    @Environment(\.modelContext) private var context

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("\(open.count) of \(notes.count) open").bold()
            ForEach(notes) { note in
                Text(note.done ? "\(note.title) (done)" : note.title)
            }
            Text("By priority").bold()
            ForEach(open) { note in
                Text("\(note.priority) \(note.title)")
            }
            Text("done: \((try? context.fetchCount(FetchDescriptor<ProbeNote>(predicate: #Predicate { $0.done }))) ?? -1)")
        }
        .padding()
    }
}
