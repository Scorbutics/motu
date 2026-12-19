// The lab's UIKit probe: not a sample. UIKit views in SwiftUI through UIViewRepresentable, as apps place
// them: a UILabel, a UIImageView of a system image in the symbol table, a spinning UIActivityIndicatorView, and a plain
// UIView sized by sizeThatFits, each in a row with a SwiftUI label: where each sits and what it shows.
// Then SwiftUI's bridges from UIKit values: swatches of Color(uiColor:) for a fixed colour, a system
// colour, components and an alpha applied after, and Image(uiImage:). Linux draws all of it through the
// generated UIKit stub (docs/proposals/ios-apple-stubs.md, kind A).
// Imported as an app imports them, on both platforms: on Linux, SwiftUI is the engine's face that
// holds UIViewRepresentable, and UIKit the generated stub.
import SwiftUI
import UIKit

struct UIKitProbe: View {
    struct Label: UIViewRepresentable {
        func makeUIView(context: Context) -> UILabel {
            let label = UILabel()
            label.text = "A UIKit label"
            return label
        }
        func updateUIView(_ uiView: UILabel, context: Context) {}
    }

    struct Picture: UIViewRepresentable {
        func makeUIView(context: Context) -> UIImageView {
            UIImageView(image: UIImage(systemName: "star"))
        }
        func updateUIView(_ uiView: UIImageView, context: Context) {}
    }

    struct Spinner: UIViewRepresentable {
        func makeUIView(context: Context) -> UIActivityIndicatorView {
            let spinner = UIActivityIndicatorView(style: .medium)
            spinner.startAnimating()
            return spinner
        }
        func updateUIView(_ uiView: UIActivityIndicatorView, context: Context) {}
    }

    struct Box: UIViewRepresentable {
        func makeUIView(context: Context) -> UIView { UIView() }
        func updateUIView(_ uiView: UIView, context: Context) {}
        func sizeThatFits(_ proposal: ProposedViewSize, uiView: UIView, context: Context) -> CGSize? {
            CGSize(width: 80, height: 30)
        }
    }

    var body: some View {
        VStack(alignment: .leading, spacing: 12) {
            HStack { Text("label"); Label() }
            HStack { Text("image"); Picture().frame(width: 30, height: 30) }
            HStack { Text("spinner"); Spinner() }
            HStack { Text("box"); Box().border(Color.red) }
            HStack(spacing: 4) {
                Text("colors")
                Color(uiColor: .red).frame(width: 24, height: 24)
                Color(uiColor: .systemBlue).frame(width: 24, height: 24)
                Color(uiColor: UIColor(red: 0.2, green: 0.6, blue: 0.4, alpha: 1)).frame(width: 24, height: 24)
                Color(uiColor: UIColor.black.withAlphaComponent(0.5)).frame(width: 24, height: 24)
            }
            HStack { Text("uiImage"); Image(uiImage: UIImage(systemName: "star") ?? UIImage()) }
        }
        .padding()
    }
}
