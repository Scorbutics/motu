// The lab's scroll-edge probe: not a sample. A scroll view in a stack, from the bar to the window's bottom:
// what it draws under the home indicator, and the navigation bar's background and title once the content is
// scrolled under it.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct ScrollEdgeProbe: View {
    /// Whether the rows are scrolled to their end.
    var scrolled: Bool = false

    var body: some View {
        NavigationStack {
            ScrollView {
                VStack(spacing: 0) {
                    ForEach(0 ..< 30, id: \.self) { index in
                        Text("Row \(index)")
                            .frame(maxWidth: .infinity)
                            .frame(height: 44)
                            .background(index.isMultiple(of: 2) ? Color.yellow : Color.white)
                    }
                }
            }
            .defaultScrollAnchor(scrolled ? .bottom : .top)
            .navigationTitle("Edges")
        }
        .frame(height: 874)
    }
}
