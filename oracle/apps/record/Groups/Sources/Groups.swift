// More questions for iOS, about what unseen apps use and no recording shows yet: groups that open, a list scrolled to
// a row, a sheet that is not full, a list by its children, a hidden status bar. A menu of pages, as Questions.
import SwiftUI

@main
struct Groups: App {
    var body: some Scene { WindowGroup { Menu() } }
}

enum Page: String, CaseIterable {
    case rows, plain, styled, outline, reader, stack, low, third, status, inspector, gestures
}

struct Menu: View {
    @State private var page: Page?

    var body: some View {
        switch page {
        case nil: VStack { ForEach(Page.allCases, id: \.self) { p in Button("page \(p.rawValue)") { page = p } } }
        case .rows: Rows()
        case .plain: Plain()
        case .styled: Rows().listStyle(.sidebar)
        case .outline: Outline()
        case .reader: Reader()
        case .stack: StackReader()
        case .low: Sheets(detents: [.height(220)])
        case .third: Sheets(detents: [.fraction(0.3), .large])
        case .status: Text("no status bar").statusBarHidden()
        case .inspector: Inspected()
        case .gestures: Gestures()
        }
    }
}

struct Rows: View {
    @State private var open = true
    @State private var closed = false
    var body: some View {
        List {
            Text("before")
            DisclosureGroup("closed", isExpanded: $closed) { Text("inside closed"); Text("second inside") }
            DisclosureGroup("open", isExpanded: $open) {
                Text("inside open")
                DisclosureGroup("nested") { Text("inside nested") }
            }
            DisclosureGroup { Text("inside labelled") } label: { Label("labelled", systemImage: "star") }
            Text("after")
        }
    }
}

struct Plain: View {
    @State private var open = true
    var body: some View {
        VStack(spacing: 12) {
            DisclosureGroup("closed") { Text("inside closed") }
            DisclosureGroup("open", isExpanded: $open) { Text("inside open"); Text("second inside") }
            DisclosureGroup { Text("inside big") } label: { Text("big").font(.title) }
            Text("after")
        }
        .padding()
    }
}

struct Leaf: Identifiable { let id: String; var children: [Leaf]? }

struct Outline: View {
    let leaves = [Leaf(id: "fruit", children: [Leaf(id: "apple"), Leaf(id: "pear")]), Leaf(id: "bread")]
    var body: some View { List(leaves, children: \.children) { Text($0.id) } }
}

struct Reader: View {
    var body: some View {
        ScrollViewReader { proxy in
            VStack {
                HStack {
                    Button("to 40") { proxy.scrollTo(40) }
                    Button("top 60") { proxy.scrollTo(60, anchor: .top) }
                    Button("centre 30") { proxy.scrollTo(30, anchor: .center) }
                    Button("to 99") { proxy.scrollTo(99, anchor: .bottom) }
                }
                List(0 ..< 100, id: \.self) { Text("row \($0)") }
            }
        }
    }
}

struct StackReader: View {
    var body: some View {
        ScrollViewReader { proxy in
            VStack {
                HStack {
                    Button("to 40") { proxy.scrollTo(40) }
                    Button("top 60") { proxy.scrollTo(60, anchor: .top) }
                    Button("centre 30") { proxy.scrollTo(30, anchor: .center) }
                    Button("to 99") { proxy.scrollTo(99, anchor: .bottom) }
                }
                ScrollView { LazyVStack { ForEach(0 ..< 100) { Text("row \($0)").frame(height: 40).id($0) } } }
            }
        }
    }
}

struct Sheets: View {
    let detents: Set<PresentationDetent>
    @State private var shown = false
    var body: some View {
        Button("open") { shown = true }
            .sheet(isPresented: $shown) {
                VStack { Text("in the sheet"); Spacer(); Button("close") { shown = false } }
                    .padding()
                    .presentationDetents(detents)
                    .presentationDragIndicator(.visible)
            }
    }
}

struct Inspected: View {
    @State private var shown = false
    var body: some View {
        Button("open") { shown = true }.inspector(isPresented: $shown) { Text("inspected") }
    }
}

struct Gestures: View {
    @State private var said = "nothing"
    var body: some View {
        VStack(spacing: 30) {
            Text("said \(said)")
            Text("spatial").frame(width: 200, height: 60).background(.yellow)
                .gesture(SpatialTapGesture().onEnded { said = "\(Int($0.location.x)) \(Int($0.location.y))" })
            Text("magnify").frame(width: 200, height: 60).background(.green)
                .gesture(TapGesture().simultaneously(with: MagnifyGesture()).onEnded { said = "tap \($0.second == nil)" })
        }
    }
}
