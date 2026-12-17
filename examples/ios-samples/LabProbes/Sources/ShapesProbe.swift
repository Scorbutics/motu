// The lab's shapes probe: not a sample. Shapes and fills apps draw often (counted in open-source apps,
// oracle/coverage/weights.json): ellipses, unevenly rounded rectangles, container-relative shapes,
// paths filled even-odd, clear fills and backgrounds, angles. Each shape carries a label the oracle's
// accessibility tree frames.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct ShapesProbe: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            HStack(spacing: 12) {
                Ellipse()
                    .fill(Color.green)
                    .frame(width: 60, height: 30)
                Text("Ellipse")
            }
            HStack(spacing: 12) {
                UnevenRoundedRectangle(topLeadingRadius: 12, bottomLeadingRadius: 0, bottomTrailingRadius: 12, topTrailingRadius: 0, style: .continuous)
                    .fill(Color.purple)
                    .frame(width: 60, height: 30)
                Text("Uneven corners")
            }
            HStack(spacing: 12) {
                UnevenRoundedRectangle(cornerRadii: RectangleCornerRadii(topLeading: 4, bottomLeading: 8, bottomTrailing: 12, topTrailing: 16))
                    .fill(Color.teal)
                    .frame(width: 60, height: 30)
                Text("Corner radii")
            }
            HStack(spacing: 12) {
                ContainerRelativeShape()
                    .fill(Color.red)
                    .frame(width: 60, height: 30)
                Text("Container relative")
            }
            HStack(spacing: 12) {
                Path { path in
                    path.addRect(CGRect(x: 0, y: 0, width: 60, height: 30))
                    path.addRect(CGRect(x: 15, y: 8, width: 30, height: 14))
                }
                .fill(Color.blue, style: FillStyle(eoFill: true, antialiased: true))
                .frame(width: 60, height: 30)
                Text("Even-odd path")
            }
            Text("Clear background")
                .padding(4)
                .background(.clear)
            Text("Turned by an empty angle")
                .rotationEffect(Angle())
            Path()
                .stroke(Color.black)
                .frame(width: 10, height: 10)
        }
        .padding(16)
    }
}
