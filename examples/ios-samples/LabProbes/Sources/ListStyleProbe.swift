// The lab's list-style probe: not a sample. One list in the style it is given, for what apps put in one
// (oracle/apps: 13 of 22 set a style, 16 use links): a link and its disclosure indicator, a link whose label
// is taller and holds a value, text, a button, a header and a footer, a section without a header, and a row
// as wide as the screen with no insets (which end is cut: blue leading, red trailing).
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct ListStyleProbe: View {
    /// plain, grouped, inset, insetGrouped or sidebar; anything else, the default.
    var style: String = ""

    var body: some View {
        NavigationStack {
            Group {
                switch style {
                case "plain": list.listStyle(.plain)
                case "grouped": list.listStyle(.grouped)
                case "inset": list.listStyle(.inset)
                case "insetGrouped": list.listStyle(.insetGrouped)
                case "sidebar": list.listStyle(.sidebar)
                default: list
                }
            }
            .navigationTitle("Lists")
        }
        // The whole window's height, so the list's end meets the home indicator's.
        .frame(height: 874)
    }

    private var list: some View {
        List {
            Section {
                NavigationLink("Link") { Text("Details") }
                NavigationLink {
                    Text("Details")
                } label: {
                    HStack {
                        Text("Tall").font(.title)
                        Spacer()
                        Text("Value").foregroundStyle(.secondary)
                    }
                }
                Text("Text")
                Button("Button") {}
            } header: {
                Text("Header")
            } footer: {
                Text("Footer")
            }
            Section {
                Text("No header")
                HStack(spacing: 0) {
                    Color.blue.frame(width: 20)
                    Color.yellow
                    Color.red.frame(width: 20)
                }
                .frame(width: 402, height: 30)
                .listRowInsets(EdgeInsets())
            }
        }
    }
}
