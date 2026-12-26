// How far a text is from a scroll view, a list and a colour beside it in a column: asked for the fifth unseen ten's
// gaps (ProFlix's disclaimer, Backtrack's sheet). One page after another, by "next".
import SwiftUI

@main
struct Scrolls: App {
    var body: some Scene { WindowGroup { Pages() } }
}

struct Pages: View {
    @State private var page = 0
    private let fonts: [(String, Font)] = [("body", .body), ("title", .title), ("large", .largeTitle)]
    var body: some View {
        VStack(alignment: .leading) {
            Button("next") { page += 1 }
            HStack(alignment: .top) {
                ForEach(fonts, id: \.0) { name, font in
                    VStack {
                        switch page {
                        // What is scrolled: a text, a colour, both; then the scroll view first; then sideways.
                        case 0: Text(name).font(font); ScrollView { Text("in \(name)") }
                        case 1: Text(name).font(font); ScrollView { box(name) }
                        case 2: Text(name).font(font); box(name)
                        case 3: Text(name).font(font); Text("in \(name)")
                        case 4: ScrollView { Text("in \(name)") }.frame(height: 100); Text(name).font(font)
                        case 5: box(name); ScrollView { box("in \(name)") }
                        case 6: Text(name).font(font).padding(.top, 30); ScrollView { VStack { Text("in \(name)") }.padding(.horizontal, 4) }
                        case 7: Text(name).font(font); ScrollView(.horizontal) { box(name) }
                        case 8: Text(name).font(font); List { Text("in \(name)") }.listStyle(.plain)
                        case 9: Text(name).font(font); GeometryReader { _ in box(name) }
                        default: ScrollView { box(name) }.frame(height: 100); ScrollView { box("in \(name)") }
                        }
                    }
                    .frame(maxWidth: .infinity)
                }
            }
        }
        .frame(maxHeight: .infinity, alignment: .top)
    }
    private func box(_ name: String) -> some View {
        Color.red.frame(width: 60, height: 40).accessibilityElement().accessibilityLabel("box \(name)")
    }
}
