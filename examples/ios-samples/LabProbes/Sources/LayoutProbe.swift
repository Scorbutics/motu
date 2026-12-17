// The lab's layout probe: not a sample. Layout calls apps make often (counted in open-source apps,
// oracle/coverage/weights.json): padding on chosen edges (an Edge.Set built several ways), all edges,
// stack layouts as values, a custom Layout that asks its subviews' ideal and zero sizes, empty
// insets and the empty modifier. Each row is text the oracle's accessibility tree frames.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct LayoutProbe: View {
    static let sides: Edge.Set = [Edge.Set(.leading), Edge.Set(.trailing)]
    static let tops = Edge.Set(.top)
    static let horizontals: HorizontalEdge.Set = [HorizontalEdge.Set(.leading)]
    static let verticals: VerticalEdge.Set = VerticalEdge.Set(.bottom)
    static let axes: Axis.Set = [.horizontal]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            Text("Padded on its sides")
                .padding(Self.sides, 24)
                .background(Color.yellow)
            Text("Padded on top")
                .padding(Self.tops, 12)
                .background(Color.orange.opacity(0.4))
            Text("Padded all round")
                .padding(.all, 6)
                .background(Color.blue.opacity(0.2))
            Text("Empty insets")
                .padding(EdgeInsets())
                .modifier(EmptyModifier())
            HStackLayout(alignment: .top, spacing: 12) {
                Text("Stack")
                Text("as a value")
            }
            VStackLayout(alignment: .trailing, spacing: 2) {
                Text("Trailing")
                Text("in a column")
            }
            Spread(spacing: 10) {
                Text("One")
                Text("Two")
                Text("Three")
            }
            .frame(width: 300)
        }
        .padding(16)
    }
}

/// A layout of the probe's own: subviews side by side at their ideal widths, the leftover space
/// shared out after a zero proposal reports what each needs at least.
private struct Spread: Layout {
    var spacing: CGFloat

    func sizeThatFits(proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) -> CGSize {
        let sizes = subviews.map { $0.sizeThatFits(.unspecified) }
        let width = sizes.reduce(0) { $0 + $1.width } + spacing * CGFloat(max(0, sizes.count - 1))
        return CGSize(width: proposal.width ?? width, height: sizes.map(\.height).max() ?? 0)
    }

    func placeSubviews(in bounds: CGRect, proposal: ProposedViewSize, subviews: Subviews, cache: inout ()) {
        let least = subviews.map { $0.sizeThatFits(.zero).width }
        let ideal = subviews.map { $0.sizeThatFits(.unspecified) }
        let used = ideal.reduce(0) { $0 + $1.width } + spacing * CGFloat(max(0, subviews.count - 1))
        let extra = subviews.isEmpty ? 0 : max(0, bounds.width - used) / CGFloat(subviews.count)
        var x = bounds.minX
        for (index, subview) in subviews.enumerated() {
            let width = max(least[index], ideal[index].width + extra)
            subview.place(at: CGPoint(x: x, y: bounds.minY), proposal: ProposedViewSize(width: width, height: ideal[index].height))
            x += width + spacing
        }
    }
}
