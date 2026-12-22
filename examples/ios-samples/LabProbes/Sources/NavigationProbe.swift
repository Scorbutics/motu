// The lab's navigation probe: not a sample. A stack whose link is active when it appears, so the oracle
// shows its destination pushed and at rest: the pushed level's inline title, its back button (titled
// with the root's title, its chevron) and its content, each framed by the oracle's view and
// accessibility trees. The root under it, and its large title, are what the back button returns to.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct NavigationProbe: View {
    @State private var pushed = true

    var body: some View {
        NavigationStack {
            List {
                NavigationLink(destination: destination, isActive: $pushed) {
                    Text("Pushed level")
                }
                Text("Root row")
            }
            .navigationTitle("Probe")
        }
        // A stack asks for no height of its own: iOS drew it 1 point high (capture 50951040719).
        .frame(height: 874)
    }

    private var destination: some View {
        VStack(alignment: .leading, spacing: 12) {
            Text("Pushed content")
            Text("A second line of it").font(.footnote)
        }
        .frame(maxWidth: .infinity, maxHeight: .infinity, alignment: .topLeading)
        .padding()
        .navigationTitle("Level")
        .navigationBarTitleDisplayMode(.inline)
    }
}
