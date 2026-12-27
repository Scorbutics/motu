// What iOS shows for what hundreds of apps use and nothing drew on Linux (docs/ios-app-survey.md): a context
// menu, a row's swipe actions, badges, a graphical date picker, the share sheet. One page a question.
import SwiftUI

@main
struct PressesApp: App {
    var body: some Scene { WindowGroup { Pages() } }
}

struct Pages: View {
    @State private var page = 0
    @State private var said = "nothing yet"

    var body: some View {
        VStack(spacing: 0) {
            HStack { Button("next") { page += 1 }; Text(said) }.frame(height: 30)
            switch page {
            case 0: Rows(said: $said)
            case 1: Cards(said: $said)
            case 2: Badges()
            case 3: Dates()
            case 4: One(said: $said)
            case 5: Many(said: $said)
            case 6: Opens(said: $said)
            case 7: Moves(said: $said)
            default: Prominent()
            }
        }
    }
}

struct Rows: View {
    @Binding var said: String
    @State private var names = ["Apple", "Banana", "Cherry", "Damson"]

    var body: some View {
        List {
            Section("Menus") {
                Text("Pressed row").contextMenu {
                    Button("Copy", systemImage: "doc.on.doc") { said = "copied" }
                    Button("Rename") { said = "renamed" }
                    Divider()
                    Menu("More") { Button("Deeper") { said = "deeper" } }
                    Button("Remove", systemImage: "trash", role: .destructive) { said = "removed" }
                }
                Button("Pressed button") { said = "tapped" }.contextMenu { Button("Only one") { said = "one" } }
            }
            Section("Swipes") {
                Text("Icons and words")
                    .swipeActions {
                        Button("Delete", systemImage: "trash", role: .destructive) { said = "deleted" }
                        Button("Flag", systemImage: "flag") { said = "flagged" }.tint(.orange)
                    }
                    .swipeActions(edge: .leading) { Button { said = "pinned" } label: { Label("Pin", systemImage: "pin") }.tint(.yellow) }
                Text("Words alone").swipeActions(allowsFullSwipe: false) { Button("Archive") { said = "archived" }; Button("A longer name") { said = "longer" }.tint(.blue) }
                VStack(alignment: .leading) { Text("A tall row"); Text("of two lines"); Text("or three") }
                    .swipeActions { Button("Mute", systemImage: "bell.slash") { said = "muted" }.tint(.indigo) }
            }
            Section("Deletes") {
                ForEach(names, id: \.self) { Text($0) }.onDelete { names.remove(atOffsets: $0); said = "\(names.count) left" }
            }
        }
    }
}

struct Cards: View {
    @Binding var said: String

    var body: some View {
        VStack {
            card("Top card", .blue).contextMenu { items }
            HStack {
                card("Left", .green).frame(width: 120).contextMenu { items }
                Spacer()
                card("Right", .orange).frame(width: 120).contextMenu { items }
            }
            card("With a preview", .purple).contextMenu { items } preview: { Text("The preview").padding(40) }
            Spacer()
            card("Bottom card", .red).contextMenu { items }
        }
        .padding()
    }

    @ViewBuilder private var items: some View {
        Button("Edit", systemImage: "pencil") { said = "edited" }
        Section("Named") { Button("Share", systemImage: "square.and.arrow.up") { said = "shared" }; Button("Off") {}.disabled(true) }
        Button("Delete", systemImage: "trash", role: .destructive) { said = "deleted" }
    }

    private func card(_ name: String, _ color: Color) -> some View {
        Text(name).foregroundStyle(.white).frame(maxWidth: .infinity, minHeight: 90).background(color, in: RoundedRectangle(cornerRadius: 16))
    }
}

struct Badges: View {
    var body: some View {
        TabView {
            List {
                Text("Three").badge(3)
                Text("None").badge(0)
                Text("Word").badge("New")
                Label("With an icon", systemImage: "star").badge(1234)
                NavigationLink("Linked") {}.badge(7)
                Text("Styled").badge(Text("Red").foregroundStyle(.red).bold())
            }
            .tabItem { Label("Three", systemImage: "tray") }.badge(3)
            Text("b").tabItem { Label("Word", systemImage: "star") }.badge("New")
            Text("c").tabItem { Label("Many", systemImage: "bell") }.badge(1234)
            Text("d").tabItem { Label("None", systemImage: "gear") }.badge(0)
        }
    }
}

struct Dates: View {
    @State private var day = Date(timeIntervalSinceReferenceDate: 763_000_000)

    var body: some View {
        VStack {
            DatePicker("When", selection: $day, displayedComponents: .date).datePickerStyle(.graphical)
            Text(day.formatted(date: .long, time: .omitted))
            DatePicker("Both", selection: $day).datePickerStyle(.graphical)
            Spacer()
        }
        .padding()
        .environment(\.timeZone, TimeZone(identifier: "UTC")!)
    }
}

struct Prominent: View {
    var body: some View {
        NavigationStack {
            List {
                Section("Plain header") { Text("one") }
                Section("Prominent header") { Text("two") }.headerProminence(.increased)
                ShareLink(item: "Some words to share")
            }
            .navigationTitle("Backed")
            .containerBackground(.yellow, for: .navigation)
        }
    }
}

/// A tap on a row of a list that has a selection.
struct One: View {
    @Binding var said: String
    @State private var one: String?

    var body: some View {
        List(selection: $one) {
            Section("By id") { ForEach(["Ash", "Beech", "Cedar"], id: \.self) { Text($0) } }
            Section("By tag") { Text("Tagged").tag("tag"); Text("Untagged"); Button("A button") { said = "tapped" } }
        }
        .onChange(of: one) { said = one ?? "none" }
    }
}

/// Several, in edit mode and out of it.
struct Many: View {
    @Binding var said: String
    @State private var many: Set<String> = ["Beech"]

    var body: some View {
        NavigationStack {
            List(["Ash", "Beech", "Cedar"], id: \.self, selection: $many) { Text($0) }
                .navigationTitle("Trees")
                .toolbar { EditButton() }
                .onChange(of: many) { said = many.sorted().joined(separator: "+") }
        }
    }
}

/// What the compact date picker and the color well open.
struct Opens: View {
    @Binding var said: String
    @State private var day = Date(timeIntervalSinceReferenceDate: 763_000_000)
    @State private var color = Color.red

    var body: some View {
        Form {
            DatePicker("Day", selection: $day, displayedComponents: .date)
            DatePicker("Time", selection: $day, displayedComponents: .hourAndMinute)
            DatePicker("Both of them", selection: $day)
            ColorPicker("Color", selection: $color)
        }
        .environment(\.timeZone, TimeZone(identifier: "UTC")!)
        .onChange(of: day) { said = day.formatted(Date.ISO8601FormatStyle()) }
    }
}

/// Rows moved by their handles.
struct Moves: View {
    @Binding var said: String
    @State private var names = ["Ash", "Beech", "Cedar", "Damson"]

    var body: some View {
        List { ForEach(names, id: \.self) { Text($0) }.onMove { names.move(fromOffsets: $0, toOffset: $1); said = names.joined(separator: "+") }.onDelete { names.remove(atOffsets: $0) } }
            .environment(\.editMode, .constant(.active))
    }
}
