// What iOS makes of a grid's spanning, unsized and flexible cells, and which colours each system symbol has of its own
// (`renderingMode(.original)`): asked for the second unseen batch's gaps. One page after another, by "next".
import SwiftUI

@main
struct Cells: App {
    var body: some Scene { WindowGroup { Pages() } }
}

struct Pages: View {
    @State private var page = 0
    var body: some View {
        ZStack(alignment: .bottom) {
            Group {
                switch page {
                case 0: Spans()
                case 1: Flexible()
                case 2: Unsized()
                case 3: Aligned()
                case 4: Offered()
                case 5...8: Symbols(page: page - 5, multicolor: false)
                default: Symbols(page: 0, multicolor: true)
                }
            }
            .frame(maxWidth: .infinity, maxHeight: .infinity)
            Button("next") { page += 1 }
        }
    }
}

/// A cell of a fixed size.
func cell(_ name: String, _ width: CGFloat, _ height: CGFloat) -> some View {
    Color.blue.frame(width: width, height: height).accessibilityElement().accessibilityLabel(name)
}
/// A cell as large as it may be.
func flexible(_ name: String) -> some View { Color.orange.accessibilityElement().accessibilityLabel(name) }

struct Spans: View {
    var body: some View {
        VStack(spacing: 24) {
            Grid {
                GridRow { cell("a1", 40, 20); cell("a2", 60, 20); cell("a3", 30, 20) }
                GridRow { cell("a4", 20, 20).gridCellColumns(2); cell("a5", 20, 20) }
                GridRow { cell("a6", 20, 20); cell("a7", 20, 20).gridCellColumns(2) }
                cell("a8", 20, 20)
            }
            Grid(alignment: .leading, horizontalSpacing: 10, verticalSpacing: 5) {
                GridRow { cell("b1", 40, 20); cell("b2", 40, 20); cell("b3", 40, 20) }
                GridRow { cell("b4", 150, 20).gridCellColumns(2); cell("b5", 20, 20) }
                GridRow { cell("b6", 20, 20); cell("b7", 20, 20).gridCellColumns(5) }
            }
            Grid {
                GridRow { cell("c1", 40, 20); cell("c2", 40, 20) }
                cell("c3", 200, 20)
                GridRow { cell("c4", 40, 20) }
            }
            Grid {
                GridRow { Text("one"); Text("two") }
                GridRow { Text("three"); Text("four") }
                Divider()
                GridRow { Text("a longer five").gridCellColumns(2) }
            }
        }
    }
}

struct Flexible: View {
    var body: some View {
        VStack(spacing: 24) {
            Grid {
                GridRow { flexible("a1"); flexible("a2"); flexible("a3") }
                GridRow { flexible("a4"); flexible("a5"); flexible("a6") }
            }
            .frame(width: 300, height: 100)
            Grid {
                GridRow { cell("b1", 40, 30); flexible("b2"); cell("b3", 60, 20) }
                GridRow { cell("b4", 20, 20); cell("b5", 20, 20); cell("b6", 20, 20) }
            }
            .frame(width: 300, height: 100)
            Grid {
                GridRow { flexible("c1").gridCellColumns(2); flexible("c2") }
                GridRow { flexible("c3"); flexible("c4"); flexible("c5") }
            }
            .frame(width: 300, height: 100)
            Grid(horizontalSpacing: 0) {
                GridRow { Text("a label that is long enough to need two lines here"); flexible("d1") }
                GridRow { Text("short"); flexible("d2").frame(height: 20) }
            }
            .frame(width: 300, height: 120)
        }
    }
}

struct Unsized: View {
    var body: some View {
        VStack(spacing: 24) {
            Grid {
                GridRow { cell("a1", 40, 40); cell("a2", 40, 40); cell("a3", 40, 40) }
                flexible("a4").gridCellUnsizedAxes(.horizontal).frame(height: 4)
                GridRow { flexible("a5").gridCellUnsizedAxes([.vertical, .horizontal]); cell("a6", 40, 40); flexible("a7").gridCellUnsizedAxes([.vertical, .horizontal]) }
            }
            Grid {
                GridRow { cell("b1", 40, 40); cell("b2", 40, 40) }
                flexible("b3").frame(height: 4)
            }
            Grid {
                GridRow { cell("c1", 40, 40); flexible("c2").gridCellUnsizedAxes(.vertical) }
                GridRow { cell("c3", 40, 20); cell("c4", 20, 20) }
            }
            Grid {
                GridRow { Text("up"); Text("down") }
                Divider().gridCellUnsizedAxes(.horizontal)
                GridRow { Text("left"); Text("right") }
            }
        }
    }
}

struct Aligned: View {
    var body: some View {
        VStack(spacing: 24) {
            Grid {
                GridRow { cell("a1", 60, 20).gridColumnAlignment(.trailing); cell("a2", 60, 20).gridColumnAlignment(.leading); cell("a3", 60, 20) }
                GridRow { cell("a4", 20, 40); cell("a5", 20, 40); cell("a6", 20, 40) }
                GridRow(alignment: .bottom) { cell("a7", 20, 40); cell("a8", 20, 10); cell("a9", 20, 10).gridCellAnchor(.topTrailing) }
            }
            Grid(alignment: .topLeading) {
                GridRow { cell("b1", 60, 40); cell("b2", 20, 20); cell("b3", 20, 20).gridCellAnchor(.center) }
                GridRow(alignment: .firstTextBaseline) { Text("big").font(.largeTitle); Text("small").font(.caption); Text("two\nlines") }
                cell("b4", 20, 20)
            }
            Grid(alignment: .trailingFirstTextBaseline) {
                GridRow { Text("Name"); Text("a value").gridColumnAlignment(.leading) }
                GridRow { Text("Place").font(.title); Text("v").font(.caption) }
            }
        }
    }
}

struct Offered: View {
    var body: some View {
        VStack(spacing: 24) {
            LazyVGrid(columns: Array(repeating: GridItem(.flexible()), count: 3)) {
                cell("a1", 20, 20); cell("a2", 20, 20).gridCellColumns(2); cell("a3", 20, 20); cell("a4", 20, 20)
            }
            HStack {
                Grid { GridRow { cell("b1", 20, 20); flexible("b2") } }.frame(height: 30)
                cell("b3", 50, 20)
            }
            Grid { GridRow { flexible("c1"); flexible("c2") } }.fixedSize()
            Grid {
                GridRow { Text("Total").bold(); Spacer(); Text("12.00") }
                GridRow { Text("Tax"); Spacer(); Text("1.20") }
            }
            .frame(width: 200)
            Grid(horizontalSpacing: 2, verticalSpacing: 2) {
                ForEach(0 ..< 3) { row in GridRow { ForEach(0 ..< 4) { column in flexible("d\(row)\(column)").aspectRatio(1, contentMode: .fit) } } }
            }
            .frame(width: 200)
        }
        .padding(.bottom, 40)
    }
}

/// 480 symbols of the list, 16 in a row, each in the middle of 24 points; what has no colour of its own is magenta.
struct Symbols: View {
    static let names = try! String(contentsOf: Bundle.main.url(forResource: "symbols", withExtension: "txt")!, encoding: .utf8).split(separator: "\n").map(String.init)
    let page: Int
    let multicolor: Bool

    var body: some View {
        Color.white.overlay(alignment: .topLeading) {
            ForEach(Array(Self.names.dropFirst(page * 480).prefix(480).enumerated()), id: \.offset) { index, name in
                symbol(name).font(.system(size: 14)).foregroundColor(Color(red: 1, green: 0, blue: 1)).frame(width: 24, height: 24)
                    .offset(x: CGFloat(index % 16) * 24 + 9, y: CGFloat(index / 16) * 24 + 60)
            }
        }
        .accessibilityHidden(true)
        .ignoresSafeArea()
    }

    @ViewBuilder private func symbol(_ name: String) -> some View {
        if multicolor { Image(systemName: name).symbolRenderingMode(.multicolor) } else { Image(systemName: name).renderingMode(.original) }
    }
}
