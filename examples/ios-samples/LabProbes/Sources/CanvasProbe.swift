// The lab's canvas probe: not a sample. Canvases drawing in the ways apps draw in them — a filled
// rectangle, a stroked ellipse, a path under a translation, a rotation and a scale, at an opacity,
// clipped, and a dashed stroke — each canvas over a colour fill of its own frame, so where and how
// each drawing lands can be told from the frame's pixels.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct CanvasProbe: View {
    static let size = CGSize(width: 110, height: 70)

    static let drawings: [(inout GraphicsContext, CGSize) -> Void] = [
        { context, size in
            context.fill(Path(CGRect(x: 10, y: 10, width: 60, height: 40)), with: .color(.red))
        },
        { context, size in
            context.stroke(Path(ellipseIn: CGRect(x: 10, y: 10, width: 80, height: 50)), with: .color(.blue), lineWidth: 4)
        },
        { context, size in
            context.translateBy(x: 30, y: 20)
            context.rotate(by: .degrees(20))
            context.fill(Path(CGRect(x: 0, y: 0, width: 50, height: 20)), with: .color(.green))
        },
        { context, size in
            context.scaleBy(x: 2, y: 1.5)
            context.fill(Path(roundedRect: CGRect(x: 5, y: 5, width: 30, height: 20), cornerRadius: 6), with: .color(.orange))
        },
        { context, size in
            context.opacity = 0.5
            context.fill(Path(CGRect(x: 10, y: 10, width: 60, height: 40)), with: .color(.black))
            context.fill(Path(ellipseIn: CGRect(x: 40, y: 20, width: 50, height: 40)), with: .color(.purple))
        },
        { context, size in
            context.clip(to: Path(ellipseIn: CGRect(origin: .zero, size: size)))
            context.fill(Path(CGRect(origin: .zero, size: size)), with: .color(.teal))
        },
        { context, size in
            var path = Path()
            path.move(to: CGPoint(x: 10, y: 60))
            path.addLine(to: CGPoint(x: 50, y: 10))
            path.addQuadCurve(to: CGPoint(x: 100, y: 60), control: CGPoint(x: 90, y: 10))
            context.stroke(path, with: .color(.indigo), style: StrokeStyle(lineWidth: 3, lineCap: .round, dash: [8, 4]))
        },
        { context, size in
            context.fill(Path(CGRect(x: -20, y: -20, width: 200, height: 40)), with: .color(.pink))
        },
    ]

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(0 ..< Self.drawings.count, id: \.self) { index in
                Canvas { context, size in
                    Self.drawings[index](&context, size)
                }
                .frame(width: Self.size.width, height: Self.size.height)
                .background(Color(red: 1, green: 0.9, blue: 0.5))
            }
        }
        .padding(8)
    }
}
