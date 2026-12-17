// The lab's style probe: not a sample. The styling calls apps make most (counted in open-source apps,
// oracle/coverage/weights.json) on plain text and shapes: foreground colours, fills, corner radii,
// overlays, shadows, fixed sizes, alignment of wrapped text, the footnote style. Each row is text the
// oracle's accessibility tree frames, so where each lands says how the call laid it out.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct StyleProbe: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 10) {
            Text("Foreground colour")
                .foregroundColor(.red)
            HStack(spacing: 8) {
                Text("Gray")
                    .foregroundColor(Color.gray)
                Text("sRGB")
                    .foregroundColor(Color(.sRGB, red: 0.1, green: 0.4, blue: 0.8, opacity: 1))
                Color.clear
                    .frame(width: 20, height: 20)
                Text(verbatim: "Verbatim 100%")
            }
            .foregroundColor(.primary)
            Text("Rounded and shadowed")
                .padding(EdgeInsets(top: 6, leading: 12, bottom: 6, trailing: 12))
                .background(Rectangle().fill(Color.yellow))
                .cornerRadius(8)
                .shadow(color: .black.opacity(0.3), radius: 4, x: 0, y: 2)
            Rectangle()
                .fill(Color.blue.opacity(0.2))
                .frame(height: 40)
                .overlay(Text("Overlay, leading"), alignment: .leading)
            Text("A line long enough to wrap across the probe, its lines centred by the alignment it asks for.")
                .multilineTextAlignment(.center)
                .fixedSize(horizontal: false, vertical: true)
            Text(LocalizedStringKey("Footnote"))
                .font(.footnote)
            Group {
                Text("In a group")
                EmptyView()
            }
            .modifier(Tinted())
            Path { path in
                path.move(to: CGPoint(x: 0, y: 10))
                path.addLine(to: CGPoint(x: 120, y: 10))
            }
            .stroke(Color.green, lineWidth: 2)
            .frame(height: 20)
            Text("Turned by nothing")
                .rotationEffect(Angle.zero, anchor: UnitPoint.zero)
        }
        .padding(16)
    }
}

/// A modifier of the probe's own: what `.modifier(_:)` applies.
private struct Tinted: ViewModifier {
    func body(content: Content) -> some View {
        content.foregroundColor(.purple)
    }
}
