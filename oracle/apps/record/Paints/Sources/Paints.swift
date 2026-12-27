// What iOS paints of a symbol given two or three styles, or a rendering mode: which part takes which style, and how
// light the parts of a hierarchical one are. A row a symbol, a column a way of painting it; three pages. The fourth: what a
// colour well opens.
import SwiftUI

@main
struct PaintsApp: App {
    var body: some Scene { WindowGroup { Pages() } }
}

struct Pages: View {
    @State private var page = 0
    @State private var color = Color.red

    static let symbols = [
        ["checkmark.circle.fill", "xmark.circle.fill", "exclamationmark.triangle.fill", "person.crop.circle.fill", "bell.slash.fill", "plus.square.fill", "heart.fill", "star.circle.fill"],
        ["xmark.circle", "plus.square", "person.crop.circle.badge.plus", "folder.badge.plus", "bell.badge.fill", "square.and.arrow.up", "trash", "externaldrive.badge.checkmark"],
        ["cloud.sun.fill", "person.2.fill", "speaker.wave.3.fill", "wifi", "calendar.badge.clock", "ellipsis.circle", "info.circle.fill", "square.stack.3d.up.fill"],
    ]

    var body: some View {
        VStack(spacing: 6) {
            Button("next") { page += 1 }.frame(height: 24)
            if page == 3 {
                ColorPicker("Color", selection: $color).labelsHidden().frame(height: 80)
                color.frame(width: 80, height: 80)
            }
            ForEach(page < 3 ? Self.symbols[page] : [], id: \.self) { name in
                HStack(spacing: 6) {
                    Group {
                        Image(systemName: name).foregroundStyle(.red, .blue)
                        Image(systemName: name).foregroundStyle(.red, .blue, .green)
                        Image(systemName: name).symbolRenderingMode(.palette).foregroundStyle(.red)
                        Image(systemName: name).symbolRenderingMode(.hierarchical).foregroundStyle(.blue)
                        Image(systemName: name).symbolRenderingMode(.multicolor).foregroundStyle(.blue)
                        Image(systemName: name).foregroundStyle(.blue)
                    }
                    .font(.system(size: 40))
                    .frame(width: 58, height: 80)
                }
            }
            Spacer(minLength: 0)
        }
    }
}
