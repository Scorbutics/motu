// The lab's rounded-corner probe: not a sample. RoundedRectangle's corners default to .continuous,
// which OpenSwiftUI on Linux draws as circular arcs: the tiles, the board and the curve plot differ
// from the oracle only along their corners (run 49944807914). Each shape here is a solid fill over
// white, large enough for the oracle's pixels to trace the curve: continuous and circular side by
// side, radii large and small, and a radius past half the side, where a corner has to give way.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct CornerProbe: View {
    static let shapes: [(radius: CGFloat, width: CGFloat, height: CGFloat)] = [
        (60, 160, 160),
        (10, 60, 40),
        (12, 60, 40),
        (30, 160, 50),
        (50, 160, 60),
    ]

    /// Continuous corners alone, large and far from half the side, so their curve is traced at
    /// many device pixels (the first pass, oracle run 49952416195, found the small ones unsqueezed).
    static let large: [(radius: CGFloat, width: CGFloat, height: CGFloat)] = [
        (24, 150, 100),
        (40, 300, 160),
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 8) {
            ForEach(0 ..< Self.shapes.count, id: \.self) { index in
                let shape = Self.shapes[index]
                HStack(spacing: 8) {
                    RoundedRectangle(cornerRadius: shape.radius, style: .continuous)
                        .fill(Color.black)
                        .frame(width: shape.width, height: shape.height)
                    RoundedRectangle(cornerRadius: shape.radius, style: .circular)
                        .fill(Color.black)
                        .frame(width: shape.width, height: shape.height)
                }
            }
            ForEach(0 ..< Self.large.count, id: \.self) { index in
                let shape = Self.large[index]
                RoundedRectangle(cornerRadius: shape.radius, style: .continuous)
                    .fill(Color.black)
                    .frame(width: shape.width, height: shape.height)
            }
        }
        .padding(8)
    }
}
