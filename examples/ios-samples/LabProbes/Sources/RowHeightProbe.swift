// The lab's row-height probe: not a sample. How much a list keeps above and below what a row holds, by kind
// of content. The oracle's 34-point text is in a 44-point row (ListStyleProbe), and an app's iOS 16
// screenshot has 60-point pictures in rows of 82 (docs/ios-app-survey.md): the version or the content decides.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct RowHeightProbe: View {
    /// `shapes`: colours of known heights, alone and beside text; `texts`: text of several sizes and lines;
    /// `links`: the same behind a link; `controls`: a toggle, a field, a stepper.
    var rows: String = "shapes"
    var plain: Bool = false

    var body: some View {
        NavigationStack {
            Group {
                if plain { list.listStyle(.plain) } else { list }
            }
            .navigationTitle("Rows")
        }
        .frame(height: 874)
    }

    private var list: some View {
        List {
            switch rows {
            case "texts":
                Text("Body")
                Text("Title").font(.title)
                Text("Large").font(.largeTitle)
                Text("Fifty").font(.system(size: 50))
                Text("One\nTwo")
                VStack(alignment: .leading) {
                    Text("Over")
                    Text("Under").font(.footnote)
                }
            case "links":
                NavigationLink("Link") { Text("Details") }
                NavigationLink { Text("Details") } label: { Text("Title").font(.title) }
                NavigationLink { Text("Details") } label: { box(60) }
                NavigationLink { Text("Details") } label: {
                    HStack {
                        box(60)
                        Text("Beside")
                    }
                }
            case "controls":
                Toggle("Toggle", isOn: .constant(true))
                TextField("Field", text: .constant(""))
                Stepper("Stepper", value: .constant(1))
                Button("Button") {}
            default:
                box(10)
                box(24)
                box(34)
                box(60)
                HStack {
                    box(60)
                    Text("Beside")
                }
                HStack {
                    box(34)
                    Text("Beside")
                }
            }
        }
    }

    private func box(_ height: CGFloat) -> some View {
        Color.blue.frame(width: 60, height: height)
    }
}
