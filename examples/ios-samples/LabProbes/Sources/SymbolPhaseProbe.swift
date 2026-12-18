// The lab's SF Symbol phase probe: not a sample. SymbolProbe's symbols again, each placed at evenly
// spread fractions of a 3× pixel, so the oracle's snapped frames can be averaged back to the size
// before snapping. Each edge of a frame snaps to the pixel grid on its own: one symbol box reads a third
// of a point more or less by where it lands (play.fill reads 17.33 and 17.67 in one row of SymbolProbe).
//
// Per case, two rows over the same colour fills as SymbolProbe:
//   baseline  `phases` cells, a 3×3 marker and the symbol in a first-text-baseline HStack, the k-th
//             cell moved k/(3·phases) of a point down and right
//   label     `labelPhases` cells, the symbol as a Label's icon beside "Hg", moved the same way
//
// measure.mjs (../../symbols) averages every cell.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct SymbolPhaseProbe: View {
    static let phases = 6
    static let labelPhases = 4

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(0 ..< SymbolProbe.cases.count, id: \.self) { index in
                rows(SymbolProbe.cases[index])
            }
        }
        .padding(8)
    }

    private func symbol(_ probe: SymbolProbe.Case) -> some View {
        Image(systemName: probe.name)
            .imageScale(probe.scale)
            .background(Color(red: 0.6, green: 0.8, blue: 1))
    }

    private var title: some View {
        Text("Hg").background(Color(red: 1, green: 0.9, blue: 0.5))
    }

    /// k of n fractions of a 3× pixel, in points.
    private func shift(_ k: Int, of n: Int) -> CGFloat {
        CGFloat(k) / CGFloat(3 * n)
    }

    private func rows(_ probe: SymbolProbe.Case) -> some View {
        VStack(alignment: .leading, spacing: 4) {
            HStack(alignment: .top, spacing: 6) {
                ForEach(0 ..< Self.phases, id: \.self) { k in
                    HStack(alignment: .firstTextBaseline, spacing: 0) {
                        Color(red: 1, green: 0.3, blue: 0.3).frame(width: 3, height: 3)
                        symbol(probe)
                    }
                    .padding(.top, shift(k, of: Self.phases))
                    .padding(.leading, shift(k, of: Self.phases))
                }
            }
            HStack(alignment: .top, spacing: 6) {
                ForEach(0 ..< Self.labelPhases, id: \.self) { k in
                    Label {
                        title
                    } icon: {
                        symbol(probe)
                    }
                    .padding(.top, shift(k, of: Self.labelPhases))
                    .padding(.leading, shift(k, of: Self.labelPhases))
                }
            }
        }
        .font(probe.font)
    }
}
