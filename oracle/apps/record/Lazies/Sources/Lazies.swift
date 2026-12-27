// Which of a hundred rows a lazy container has made, and which it has told that they appeared: at rest, then scrolled
// to the fiftieth and to the last. Asked for the eighth unseen ten's gaps (a list whose last row asks for the next page,
// a grid of a thousand cells). One page after another, by "next".
import SwiftUI

@main
struct Lazies: App {
    var body: some Scene { WindowGroup { Pages() } }
}

/// What rows say of themselves; read when `report` is touched, so that saying it moves nothing.
final class Log {
    static var made: Set<Int> = [], shown: Set<Int> = [], appeared = 0, left = 0, height: CGFloat = 0
    static func reset() { made = []; shown = []; appeared = 0; left = 0; height = 0 }
    static func span(_ set: Set<Int>) -> String { set.isEmpty ? "none" : "\(set.min()!)-\(set.max()!) of \(set.count)" }
    static var text: String { "made \(span(made)); shown \(span(shown)); appeared \(appeared); left \(left); long \(Int(height.rounded()))" }
}

struct Row: View {
    var index: Int
    var isEven = true
    var body: some View {
        let _ = Log.made.insert(index)
        Text("row \(index)")
            .frame(minWidth: 60, minHeight: isEven ? 60 : 40 + CGFloat(index % 3) * 20)
            .onAppear { Log.shown.insert(index); Log.appeared += 1 }
            .onDisappear { Log.shown.remove(index); Log.left += 1 }
    }
}

struct Pages: View {
    @State private var page = 0
    @State private var report = "-"
    var body: some View {
        ScrollViewReader { proxy in
            VStack {
                HStack(spacing: 16) {
                    Button("next") { Log.reset(); report = "-"; page += 1 }
                    Button("fifty") { proxy.scrollTo(50, anchor: .top) }
                    Button("last") { proxy.scrollTo(99) }
                    Button("report") { report = Log.text }
                }
                Text(report).font(.caption2)
                content.id(page)
            }
        }
    }

    @ViewBuilder private var content: some View {
        switch page {
        case 0: List { ForEach(0 ..< 100, id: \.self) { Row(index: $0) } }
        case 1: ScrollView { LazyVStack(spacing: 0) { ForEach(0 ..< 100, id: \.self) { Row(index: $0) } }.background(tall) }
        case 2: ScrollView { LazyVGrid(columns: [GridItem(), GridItem()], spacing: 0) { ForEach(0 ..< 100, id: \.self) { Row(index: $0) } }.background(tall) }
        case 3: ScrollView { LazyVStack(spacing: 0) { ForEach(0 ..< 100, id: \.self) { Row(index: $0, isEven: false) } }.background(tall) }
        case 4: ScrollView(.horizontal) { LazyHStack(spacing: 0) { ForEach(0 ..< 100, id: \.self) { Row(index: $0) } } }
        case 5: List { ForEach(0 ..< 10, id: \.self) { section in Section("section \(section)") { ForEach(section * 10 ..< section * 10 + 10, id: \.self) { Row(index: $0) } } } }
        case 6: ScrollView { VStack(spacing: 0) { ForEach(0 ..< 100, id: \.self) { Row(index: $0) } }.background(tall) }
        // In the same scroll view, two one after the other; and one in no scroll view.
        case 7: ScrollView { LazyVStack(spacing: 0) { ForEach(0 ..< 50, id: \.self) { Row(index: $0) } }; LazyVStack(spacing: 0) { ForEach(50 ..< 100, id: \.self) { Row(index: $0) } } }
        default: LazyVStack(spacing: 0) { ForEach(0 ..< 100, id: \.self) { Row(index: $0) } }.frame(height: 300, alignment: .top).clipped()
        }
    }

    private var tall: some View {
        GeometryReader { proxy in Color.clear.onChange(of: proxy.size.height, initial: true) { _, new in Log.height = new } }
    }
}
