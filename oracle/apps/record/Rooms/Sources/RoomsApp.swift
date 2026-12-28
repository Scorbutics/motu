// What a page is in, asked of iOS: seven tabs (a bar holds five), a sheet and a cover of several views, a page made
// dark by hand, and an accent that is the accent.
import SwiftUI

@main
struct RoomsApp: App {
    var body: some Scene { WindowGroup { Rooms() } }
}

struct Rooms: View {
    @AppStorage("night") private var night = false

    var body: some View {
        TabView {
            First().tabItem { Label("One", systemImage: "star") }
            NavigationView {
                List {
                    Text("A dark row")
                    Text("Said softly").foregroundStyle(.secondary)
                }
                .navigationTitle("Dark")
            }
            .environment(\.colorScheme, .dark)
            .tabItem { Label("Two", systemImage: "moon") }
            VStack { Text("On dark"); Text("In a panel").padding().background(Color(.systemBackground)) }
                .environment(\.colorScheme, .dark)
                .tabItem { Label("Three", systemImage: "circle") }
            Text("The fourth").tabItem { Label("Four", systemImage: "square") }
            NavigationView { Text("The fifth").navigationTitle("Fifth") }.tabItem { Label("Five", systemImage: "heart") }
            Text("The sixth").tabItem { Label("Six", systemImage: "bell") }
            Text("The seventh").tabItem { Text("Seven") }
        }
        .preferredColorScheme(night ? .dark : nil)
    }
}

struct First: View {
    @State private var sheet = false
    @State private var cover = false
    @State private var text = ""
    @AppStorage("night") private var night = false

    var body: some View {
        VStack(spacing: 20) {
            Button("A sheet") { sheet = true }
            Button("A cover") { cover = true }
            Text("Its accent").foregroundColor(.accentColor).accentColor(.accentColor)
            Text("An outer accent").foregroundColor(.accentColor).accentColor(.accentColor).accentColor(.orange)
            Button(night ? "To day" : "To night") { night.toggle() }
            Menu("Choices") {
                Button("Copy", systemImage: "doc.on.doc") {}
                Button("Share") {}
                Divider()
                Button("Delete", role: .destructive) {}
            }
            TextField("Type here", text: $text).accentColor(.red)
        }
        .padding()
        .sheet(isPresented: $sheet) { Several() }
        .fullScreenCover(isPresented: $cover) { Several() }
    }
}

struct Several: View {
    @Environment(\.dismiss) private var dismiss

    var body: some View {
        VStack { Text("At the top"); Text("and under it") }
        Spacer()
        Button("Close") { dismiss() }
        Spacer()
    }
}
