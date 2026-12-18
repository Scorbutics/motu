// The lab's colour-name probe: not a sample. A colour picker for each colour of a grid over hue,
// saturation and brightness, and for each grey, its label the colour's index. A colour picker's
// accessibility value is the name the platform gives its colour ("cyan blue"): the semantics of this
// frame are that naming, colour by colour, which OpenSwiftUI on Linux has no other way to know.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct ColorNameProbe: View {
    struct Swatch {
        var hue: Double
        var saturation: Double
        var brightness: Double
    }

    static let levels: [Double] = [0.2, 0.45, 0.7, 1]

    /// Every 15° of hue at each saturation and brightness level, then eleven greys, black to white.
    static let swatches: [Swatch] = {
        var swatches: [Swatch] = []
        for hue in stride(from: 0.0, to: 360.0, by: 15.0) {
            for saturation in levels {
                for brightness in levels {
                    swatches.append(Swatch(hue: hue / 360, saturation: saturation, brightness: brightness))
                }
            }
        }
        for grey in 0 ... 10 {
            swatches.append(Swatch(hue: 0, saturation: 0, brightness: Double(grey) / 10))
        }
        return swatches
    }()

    static let columns = 10

    static func color(_ index: Int) -> Color {
        let swatch = swatches[index]
        return Color(hue: swatch.hue, saturation: swatch.saturation, brightness: swatch.brightness)
    }

    @ViewBuilder
    static func picker(_ index: Int) -> some View {
        #if OpenSwiftUI
        // OpenSwiftUI has no colour picker yet: the colour alone, where the picker's swatch is.
        color(index).frame(width: 28, height: 28)
        #else
        ColorPicker("c\(index)", selection: .constant(color(index)))
            .labelsHidden()
        #endif
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            ForEach(0 ..< (Self.swatches.count + Self.columns - 1) / Self.columns, id: \.self) { row in
                HStack(spacing: 4) {
                    ForEach(row * Self.columns ..< min(Self.swatches.count, (row + 1) * Self.columns), id: \.self) { index in
                        Self.picker(index)
                    }
                }
            }
        }
        .padding(8)
    }
}
