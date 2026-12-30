import SwiftUI

/// How large layout makes a system symbol, by the size of the font around it, and what a segmented control asks for:
/// each measured by SwiftUI itself and written as text.
@main
struct SymbolSizesApp: App {
    var body: some Scene { WindowGroup { Pages() } }
}

private let names = [
    "square", "star", "star.fill", "heart.fill", "person", "person.circle.fill", "gearshape", "chevron.right", "plus", "trash",
    "house.fill", "bell", "magnifyingglass", "xmark", "checkmark", "play.fill", "calendar", "clock", "circle", "ellipsis",
]
private let sizes: [CGFloat] = [8, 10, 11, 12, 13, 14, 15, 16, 17, 18, 20, 22, 24, 26, 28, 30, 34, 40, 48, 60, 80, 100]

private struct Pages: View {
    @State private var page = 0

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            Button("Next") { page += 1 }
            switch page {
            case 0 ..< 5:
                ForEach(names[page * 4 ..< page * 4 + 4], id: \.self) { name in
                    ForEach([0, 8, 16], id: \.self) { from in
                        HStack(spacing: 6) {
                            ForEach(sizes[from ..< min(from + 8, sizes.count)], id: \.self) { size in
                                Measured(name: "\(name) \(Int(size))") { Image(systemName: name).font(.system(size: size)) }
                            }
                        }
                    }
                }
            case 5:
                ForEach([Font.Weight.light, .medium, .semibold, .bold], id: \.self) { weight in
                    ForEach(names.prefix(4), id: \.self) { name in
                        HStack(spacing: 6) {
                            ForEach([CGFloat(12), 17, 24, 34, 48], id: \.self) { size in
                                Measured(name: "\(name) \(Int(size)) \(weight == .light ? "light" : weight == .medium ? "medium" : weight == .bold ? "bold" : "semibold")") {
                                    Image(systemName: name).font(.system(size: size, weight: weight))
                                }
                            }
                        }
                    }
                }
            default:
                Segments(titles: ["A", "B"])
                Segments(titles: ["One", "Longer"])
                Segments(titles: ["Day", "Week", "Month"])
                Segments(titles: ["Everything", "Nothing at all"])
                Segments(titles: ["1", "2", "3", "4", "5"])
            }
        }
        .font(.system(size: 7))
    }
}

private struct Segments: View {
    let titles: [String]

    var body: some View {
        Measured(name: "segments " + titles.joined(separator: " ")) {
            Picker("", selection: .constant(titles[0])) { ForEach(titles, id: \.self) { Text($0) } }.pickerStyle(.segmented).fixedSize()
        }
    }
}

/// What it is and its size, a text; the thing itself behind it, not seen.
private struct Measured<Content: View>: View {
    let name: String
    @ViewBuilder let content: Content
    @State private var size = CGSize.zero

    var body: some View {
        Text("\(name) = \(String(format: "%.3f", size.width)) \(String(format: "%.3f", size.height))")
            .background {
                content.fixedSize().hidden().accessibilityHidden(true)
                    .background(GeometryReader { g in Color.clear.onAppear { size = g.size } })
            }
    }
}
