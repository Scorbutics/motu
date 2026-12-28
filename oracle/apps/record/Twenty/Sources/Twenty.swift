// What twenty apps' screens left open: when a back button gives its title up, when a search field starts out of
// sight, where a word too long is cut, rows of two lines, and a chart's axes. One question a page; "next" turns it.
import Charts
import SwiftUI

@main
struct TwentyApp: App {
    var body: some Scene { WindowGroup { Pages() } }
}

struct Pages: View {
    @State private var page = 0
    static let backs: [(Int, Int, Bool)] = [(11, 8, true), (12, 8, true), (13, 8, true), (14, 8, true), (15, 8, true),
                                            (14, 4, false), (15, 4, false), (16, 4, false), (6, 18, true), (8, 18, true), (20, 0, true)]

    var body: some View {
        content.id(page)
            .overlay(alignment: .bottom) { Button("next") { page += 1 }.padding(.bottom, 4) }
    }

    @ViewBuilder private var content: some View {
        if page < Self.backs.count {
            let (back, title, isInline) = Self.backs[page]
            Pushed(back: String(repeating: "8", count: back), title: String(repeating: "8", count: title), isInline: isInline)
        } else {
            switch page - Self.backs.count {
            case 0: NavigationView { ZStack { Rows().searchable(text: .constant("")) }.navigationTitle("Old, stack, scroll") }
            case 1: NavigationView { Rows().searchable(text: .constant("")).navigationTitle("Old, scroll") }
            case 2: NavigationStack { Rows().searchable(text: .constant("")).navigationTitle("Scroll") }
            case 3: NavigationStack { ZStack { Rows() }.searchable(text: .constant("")).navigationTitle("Stack outside") }
            case 4: NavigationStack { ZStack { Lines().searchable(text: .constant("")) }.navigationTitle("Stack, list") }
            case 5: NavigationStack { Lines().searchable(text: .constant("")).navigationTitle("List") }
            case 6: NavigationStack { ZStack { Rows().searchable(text: .constant("")) }.navigationTitle("Inline").navigationBarTitleDisplayMode(.inline) }
            case 7: Words()
            case 8: Lined()
            case 9: Inflected()
            case 10: Charted()
            case 11: Dated()
            default: ContentUnavailableView("No Codes", systemImage: "ticket", description: Text("Use the Add menu to import codes or add an App."))
            }
        }
    }
}

struct Pushed: View {
    let back: String, title: String, isInline: Bool
    @State private var path = [1]
    var body: some View {
        NavigationStack(path: $path) {
            Text("root").navigationTitle(back)
                .navigationDestination(for: Int.self) { _ in
                    Text("pushed").navigationTitle(title).navigationBarTitleDisplayMode(isInline ? .inline : .large)
                }
        }
    }
}

struct Rows: View {
    var body: some View { ScrollView { ForEach(0 ..< 40) { Text("Row \($0)").frame(height: 30) } } }
}

struct Lines: View {
    var body: some View { List { ForEach(0 ..< 40) { Text("Row \($0)") } } }
}

struct Words: View {
    let words = ["square.and.arrow.up", "square.and.arrow.up.trianglebadge", "internationalization", "a internationalization", "Donaudampfschifffahrt",
                 "rectangle.portrait.and.arrow.right", "https://example.org/a/long/path", "understanding misunderstandings"]
    var body: some View {
        VStack(alignment: .leading, spacing: 6) {
            ForEach(words, id: \.self) { word in
                HStack(alignment: .top, spacing: 10) {
                    Text(word).font(.caption).frame(width: 100).border(.gray)
                    Text(word).font(.body).frame(width: 110, alignment: .leading).border(.gray)
                    Text(word).font(.caption).lineLimit(2).multilineTextAlignment(.center).frame(width: 80).border(.gray)
                }
            }
        }
    }
}

struct Lined: View {
    @State private var text = ""
    @State private var choice = 0
    @State private var isOn = true
    var body: some View {
        Form {
            Section("Picker") {
                Picker("Card Type", selection: $choice) { Text("American Express Personal Gold Card").tag(0); Text("Other").tag(1) }
                Picker("Short", selection: $choice) { Text("One").tag(0); Text("Other").tag(1) }
            }
            Section("Field and error") {
                VStack(alignment: .leading) { TextField("First name", text: $text); Text("First name is required").font(.system(size: 10)) }
                VStack(alignment: .leading) { SecureField("Password", text: $text); Text("Password is required").font(.system(size: 10)) }
                VStack(alignment: .leading) { Text("Plain"); Text("Plain is required").font(.system(size: 10)) }
            }
            Section("Others") {
                Toggle("A switch whose title is long enough to take two lines of it", isOn: $isOn)
                LabeledContent("Label", value: "A value long enough to take two lines of the row it is in")
                Button("A button whose title is long enough to take two lines") {}
            }
        }
    }
}

struct Inflected: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach([0, 1, 2, 5296], id: \.self) { n in
                Text("^[\(n) symbol](inflect: true)")
                Text("^[\(n) box](inflect: true), ^[\(n) city](inflect: true), ^[\(n) person](inflect: true)")
            }
            Text("write to someone@example.com today")
            Text("see https://example.org/a now")
            Text("see www.example.org now")
            Text("see example.org or call 555 123 4567")
            Text(verbatim: "someone@example.com, verbatim")
        }
    }
}

struct Pair: Identifiable {
    var id: Int
    var x: Double
    var y: Double
    var name = ""
}

struct Charted: View {
    private func pairs(_ ys: [Double], step: Double = 1, from: Double = 0) -> [Pair] { ys.enumerated().map { Pair(id: $0.offset, x: from + Double($0.offset) * step, y: $0.element) } }
    private let days = [Pair(id: 0, x: 160, y: 3, name: "Mon"), Pair(id: 1, x: 420, y: 10, name: "Tue"), Pair(id: 2, x: 120, y: 5, name: "Wed")]

    var body: some View {
        VStack(spacing: 10) {
            HStack {
                Chart(pairs([4200, 8100, 6900, 10400, 7800, 12100])) { LineMark(x: .value("x", $0.x), y: .value("y", $0.y)) }
                Chart(pairs([12, 66, 40, 15, 60], step: 25)) { LineMark(x: .value("x", $0.x), y: .value("y", $0.y)) }
            }.frame(height: 150)
            HStack {
                Chart(days) { BarMark(x: .value("Day", $0.name), y: .value("Count", $0.y)) }
                Chart(days) { BarMark(x: .value("Count", $0.x), y: .value("Day", $0.name)) }
            }.frame(height: 150)
            Chart(pairs([2, 7, 10, 8, 1, 1], step: 40, from: 60)) { BarMark(xStart: .value("Latency", $0.x), xEnd: .value("Latency", $0.x + 40), y: .value("Count", $0.y)) }
                .chartXAxisLabel("Latency (ms)").chartYAxisLabel("Count").frame(height: 150)
            Chart(pairs([-0.8, -0.49, -0.18, 0.13, 0.44, 0.75], step: 0.13)) { PointMark(x: .value("x", $0.x), y: .value("y", $0.y)).foregroundStyle(by: .value("k", $0.id < 3 ? "one" : "two")) }
                .frame(height: 150)
        }.padding()
    }
}

struct Dated: View {
    // Fixed days, in the calendar of where it runs.
    private func day(_ n: Double) -> Date { Calendar.current.date(from: DateComponents(year: 2026, month: 5, day: 9))!.addingTimeInterval(n * 86400) }
    private func points(_ span: Double) -> [Pair] {
        let ys: [Double] = [95, 107, 99, 103, 91, 108, 100, 96, 104]
        return ys.enumerated().map { Pair(id: $0.offset, x: Double($0.offset) * span / 8, y: $0.element) }
    }
    var body: some View {
        VStack(spacing: 10) {
            ForEach([6.0, 16, 3, 45, 200], id: \.self) { span in
                Chart(points(span)) { LineMark(x: .value("t", day($0.x)), y: .value("y", $0.y)) }
                    .chartYScale(domain: 90 ... 110).frame(height: 125)
            }
        }.padding()
    }
}
