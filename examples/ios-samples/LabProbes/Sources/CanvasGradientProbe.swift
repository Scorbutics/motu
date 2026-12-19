// The lab's canvas gradient probe: not a sample. Canvases filling and stroking with gradients — a
// linear one along a rectangle and across it under a rotation, a radial one and the same under a
// non-uniform scale, a conic one, a linear stroke, a radial fill at an opacity, and a gradient
// given as a shape style — each canvas over a colour fill of its own frame, so where each
// gradient starts and ends can be told from the frame's pixels.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct CanvasGradientProbe: View {
    static let size = CGSize(width: 110, height: 70)

    static let colors = Gradient(colors: [.red, .blue])

    static let drawings: [(inout GraphicsContext, CGSize) -> Void] = [
        { context, size in
            context.fill(
                Path(CGRect(x: 10, y: 10, width: 90, height: 50)),
                with: .linearGradient(colors, startPoint: CGPoint(x: 10, y: 0), endPoint: CGPoint(x: 100, y: 0))
            )
        },
        { context, size in
            context.translateBy(x: 55, y: 35)
            context.rotate(by: .degrees(30))
            context.fill(
                Path(CGRect(x: -40, y: -20, width: 80, height: 40)),
                with: .linearGradient(colors, startPoint: CGPoint(x: -40, y: 0), endPoint: CGPoint(x: 40, y: 0))
            )
        },
        { context, size in
            context.fill(
                Path(CGRect(origin: .zero, size: size)),
                with: .radialGradient(colors, center: CGPoint(x: 55, y: 35), startRadius: 5, endRadius: 30)
            )
        },
        { context, size in
            context.scaleBy(x: 2, y: 1)
            context.fill(
                Path(CGRect(x: 0, y: 0, width: 55, height: 70)),
                with: .radialGradient(colors, center: CGPoint(x: 27.5, y: 35), startRadius: 0, endRadius: 25)
            )
        },
        { context, size in
            context.fill(
                Path(ellipseIn: CGRect(x: 25, y: 5, width: 60, height: 60)),
                with: .conicGradient(Gradient(colors: [.red, .yellow, .green, .blue, .red]), center: CGPoint(x: 55, y: 35), angle: .degrees(90))
            )
        },
        { context, size in
            context.stroke(
                Path(ellipseIn: CGRect(x: 15, y: 10, width: 80, height: 50)),
                with: .linearGradient(colors, startPoint: CGPoint(x: 15, y: 10), endPoint: CGPoint(x: 95, y: 60)),
                lineWidth: 6
            )
        },
        { context, size in
            context.opacity = 0.5
            context.fill(
                Path(CGRect(x: 10, y: 10, width: 90, height: 50)),
                with: .radialGradient(colors, center: CGPoint(x: 10, y: 10), startRadius: 0, endRadius: 100)
            )
        },
        { context, size in
            context.fill(
                Path(roundedRect: CGRect(x: 10, y: 10, width: 90, height: 50), cornerRadius: 10),
                with: .style(LinearGradient(colors: [.green, .purple], startPoint: .top, endPoint: .bottom))
            )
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
