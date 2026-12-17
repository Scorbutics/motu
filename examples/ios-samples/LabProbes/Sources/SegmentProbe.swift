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
        (["A", "A much longer title"], 362),
    ] + sweep

    /// Width by width, so the rounding that splits a control between its segments shows: the
    /// first pass (oracle run 49952416195) found the split independent of the titles.
    static let sweep: [(titles: [String], width: CGFloat)] = [
        (4, 356),
        (4, 357),
        (4, 358),
        (4, 359),
        (4, 360),
        (4, 361),
        (4, 362),
        (4, 363),
        (4, 364),
        (4, 365),
        (4, 366),
        (5, 358),
        (5, 359),
        (5, 360),
        (5, 361),
        (5, 362),
        (3, 299),
        (3, 300),
        (3, 301),
        (3, 302),
        (3, 303),
        (3, 304),
        (2, 360),
        (2, 361),
        (2, 362),
        (2, 363),
    ].map { (n: Int, width: CGFloat) in ((0 ..< n).map { String(UnicodeScalar(UInt8(65 + $0))) }, width) }

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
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
