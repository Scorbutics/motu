// The lab's font-weight probe: not a sample. One line of text at each Font.Weight, at the sizes the
// samples set text in, each line over a colour fill whose frame the oracle's view tree reports. The
// lab font (Inter) is variable: how wide a line is says which point of its weight axis the platform
// set it at, so the width at each weight is what OpenSwiftUI on Linux maps a weight to.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct WeightProbe: View {
    static let weights: [Font.Weight] = [.ultraLight, .thin, .light, .regular, .medium, .semibold, .bold, .heavy, .black]

    static let sizes: [CGFloat] = [16, 17]

    var body: some View {
        VStack(alignment: .leading, spacing: 2) {
            ForEach(0 ..< Self.sizes.count, id: \.self) { size in
                ForEach(0 ..< Self.weights.count, id: \.self) { weight in
                    Text("Hamburgefonstiv 0123")
                        .font(.system(size: Self.sizes[size], weight: Self.weights[weight]))
                        .fixedSize()
                        .background(Color(red: 1, green: 0.9, blue: 0.5))
                }
            }
        }
        .padding(8)
    }
}
