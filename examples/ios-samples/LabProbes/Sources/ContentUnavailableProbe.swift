// The lab's content-unavailable probe: not a sample. ContentUnavailableView in its forms, each in a
// frame of its own over a colour fill: with a drawn symbol and with a symbol the system lacks, with
// and without a description and actions, and the search forms. Where its icon, title, description
// and actions are set, and how far apart, is what each form's frame reports.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct ContentUnavailableProbe: View {
    var body: some View {
        VStack(alignment: .leading, spacing: 4) {
            cell { ContentUnavailableView("Lab", systemImage: "star") }
            cell { ContentUnavailableView("Lab", systemImage: "star", description: Text("Description")) }
            cell { ContentUnavailableView("Lab", systemImage: "magnifyingglass", description: Text("Description")) }
            cell { ContentUnavailableView("Lab", systemImage: "LabNoSuchSymbol", description: Text("Description")) }
            cell {
                ContentUnavailableView {
                    Label("Lab", systemImage: "star")
                } description: {
                    Text("Description")
                } actions: {
                    Button("Retry") {}
                }
            }
            cell {
                ContentUnavailableView {
                    Label("Lab", systemImage: "LabNoSuchSymbol")
                } description: {
                    Text("Description")
                } actions: {
                    Button("Retry") {}
                }
            }
            cell {
                ContentUnavailableView {
                    Text("Lab")
                } actions: {
                    Button("Retry") {}
                }
            }
            cell { ContentUnavailableView.search }
            cell { ContentUnavailableView.search(text: "Lab") }
        }
        .padding(8)
    }

    private func cell(@ViewBuilder _ content: () -> some View) -> some View {
        content()
            .frame(width: 300, height: 220)
            .background(Color(red: 0.6, green: 0.8, blue: 1))
    }
}
