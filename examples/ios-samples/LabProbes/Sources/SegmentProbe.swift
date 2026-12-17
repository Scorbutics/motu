// The lab's segmented-picker probe: not a sample. TimingCurves' picker (362 points, four titles)
// gives its segments 89, 90, 89 and 91 points on the oracle, not four equal ones (run 49944807914):
// how a segmented control splits its width is what this measures. Each row is a picker at a set
// width, titles short and long, two to five segments; the oracle's view tree reports every
// segment's frame.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct SegmentProbe: View {
    static let rows: [(titles: [String], width: CGFloat)] = [
        (["Linear", "Ease In", "Ease Out", "Ease In-Out"], 362),
        (["A", "B", "C", "D"], 362),
        (["Ease In-Out", "Ease Out", "Ease In", "Linear"], 362),
        (["Linear", "Ease In", "Ease Out", "Ease In-Out"], 300),
        (["A", "A much longer title"], 362),
        (["One", "Two", "Three"], 301),
        (["One", "Two", "Three"], 302),
        (["One", "Two", "Three", "Four", "Five"], 362),
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(0 ..< Self.rows.count, id: \.self) { row in
                Picker("Row \(row)", selection: .constant(row % Self.rows[row].titles.count)) {
                    ForEach(0 ..< Self.rows[row].titles.count, id: \.self) { index in
                        Text(Self.rows[row].titles[index]).tag(index)
                    }
                }
                .pickerStyle(.segmented)
                .frame(width: Self.rows[row].width)
            }
        }
        .padding(8)
    }
}
