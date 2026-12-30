// Where the pages of a tab view begin when it goes on under what is above it: a bar, a sheet's top, the status bar.
// One question a page; "next" turns it.
import SwiftUI

@main
struct PagedApp: App {
    var body: some Scene { WindowGroup { Questions() } }
}

struct Questions: View {
    @State private var page = 0
    @State private var isShown = false

    var body: some View {
        content.id(page)
            .overlay(alignment: .bottom) { Button("next") { page += 1; isShown = page == 8 }.padding(.bottom, 4) }
            .sheet(isPresented: $isShown) { NavigationStack { Pages().ignoresSafeArea().titled("Sheet") } }
    }

    @ViewBuilder private var content: some View {
        switch page {
        case 0: NavigationStack { Pages().ignoresSafeArea().titled("Under the bar") }
        case 1: NavigationStack { Pages().titled("Clear of it") }
        case 2: NavigationStack { Pages(isScrolled: false).ignoresSafeArea().titled("Not scrolled") }
        case 3: NavigationStack { Pages().ignoresSafeArea(edges: .bottom).titled("Under the end") }
        case 4: NavigationStack { Pages().ignoresSafeArea().navigationTitle("Large") }
        case 5: Pages().ignoresSafeArea()
        case 6: VStack(spacing: 0) { Color.yellow.frame(height: 100); Pages().ignoresSafeArea() }
        case 7: NavigationStack { TabView { Rows().tabItem { Text("One") } }.ignoresSafeArea().titled("Tabs") }
        default: Text("under the sheet")
        }
    }
}

struct Pages: View {
    var isScrolled = true
    var body: some View {
        TabView {
            if isScrolled { Rows() } else { VStack { Text("top"); Spacer(); Text("bottom") }.background(.green) }
            Text("two")
        }
        .tabViewStyle(.page(indexDisplayMode: .never))
    }
}

struct Rows: View {
    var body: some View { ScrollView { VStack(spacing: 0) { ForEach(0 ..< 40) { Text("Row \($0)").frame(height: 30) } } } }
}

extension View {
    func titled(_ title: String) -> some View { navigationTitle(title).navigationBarTitleDisplayMode(.inline) }
}
