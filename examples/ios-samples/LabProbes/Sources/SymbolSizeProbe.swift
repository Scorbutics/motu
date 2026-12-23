// The lab's symbol-size probe: not a sample. The SF Symbols at least two of the surveyed apps use
// (oracle/apps), each at the body font: its box over a blue fill, and beside it a 3 × 3 marker whose bottom is
// the symbol's baseline, as in SymbolProbe. Their sizes are what the oracle measures here; the drawings Linux
// puts in those boxes are open-licence stand-ins.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct SymbolSizeProbe: View {
    static let names: [String] = [
        "trash",
        "plus",
        "checkmark",
        "ellipsis",
        "exclamationmark.triangle.fill",
        "square.and.arrow.up",
        "chevron.right",
        "xmark",
        "checkmark.circle.fill",
        "info.circle",
        "arrow.clockwise",
        "clock",
        "chevron.down",
        "chevron.left",
        "ellipsis.circle",
        "exclamationmark.triangle",
        "folder",
        "gearshape",
        "magnifyingglass",
        "pencil",
        "plus.circle",
        "slider.horizontal.3",
        "star",
        "star.fill",
        "xmark.circle.fill",
        "chevron.up",
        "doc.on.doc",
        "globe",
        "plus.circle.fill",
        "square.and.arrow.down",
        "arrow.counterclockwise",
        "arrow.left.arrow.right",
        "arrow.right",
        "arrow.triangle.2.circlepath",
        "arrow.up.arrow.down",
        "arrow.up.right",
        "bolt.fill",
        "checkmark.circle",
        "chevron.forward",
        "chevron.up.chevron.down",
        "circle",
        "clock.arrow.circlepath",
        "externaldrive",
        "gear",
        "heart",
        "heart.fill",
        "line.3.horizontal.decrease",
        "play.fill",
        "square.and.pencil",
        "tag",
        "timer",
        "arrow.down",
        "arrow.up",
        "arrow.uturn.forward",
        "bell.fill",
        "calendar",
        "calendar.badge.clock",
        "camera.fill",
        "character.cursor.ibeam",
        "chart.bar",
        "chart.line.uptrend.xyaxis",
        "chevron.backward",
        "chevron.left.forwardslash.chevron.right",
        "doc",
        "eye.slash",
        "eyedropper",
        "flame.fill",
        "gearshape.fill",
        "hand.tap.fill",
        "icloud.fill",
        "line.3.horizontal",
        "line.3.horizontal.decrease.circle",
        "list.bullet",
        "list.number",
        "lock",
        "lock.fill",
        "minus",
        "minus.circle.fill",
        "network",
        "pause",
        "pause.circle",
        "pause.circle.fill",
        "person.fill",
        "pin.fill",
        "play",
        "questionmark.circle",
        "rectangle.on.rectangle",
        "rectangle.stack",
        "square.grid.2x2",
        "square.stack.3d.up",
        "square.stack.3d.up.fill",
        "text.alignleft",
        "textformat",
        "trash.fill",
        "wave.3.right",
        "xmark.circle",
    ]
    static let columns = 6

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(0 ..< (Self.names.count + Self.columns - 1) / Self.columns, id: \.self) { row in
                HStack(alignment: .firstTextBaseline, spacing: 12) {
                    ForEach(Self.names.dropFirst(row * Self.columns).prefix(Self.columns), id: \.self) { name in
                        HStack(alignment: .firstTextBaseline, spacing: 0) {
                            Color(red: 1, green: 0.3, blue: 0.3).frame(width: 3, height: 3)
                            Image(systemName: name).background(Color(red: 0.6, green: 0.8, blue: 1))
                        }
                    }
                }
            }
        }
        .padding(8)
    }
}
