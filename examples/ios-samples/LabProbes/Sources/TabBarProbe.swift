// The lab's tab-bar probe: not a sample. A tab bar over rows that go on under it: its background while
// something is behind it and once the content is scrolled to its end, and its items as apps write them: an
// image over a text in a stack, a label, a text alone, an image alone, each symbol outlined as written.
#if OpenSwiftUI
import OpenSwiftUI
#else
import SwiftUI
#endif

struct TabBarProbe: View {
    /// Whether the rows are scrolled to their end.
    var scrolled: Bool = false

    var body: some View {
        TabView {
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
            .tabItem {
                VStack {
                    Image(systemName: "star")
                    Text("Stack")
                }
            }
            Text("Second").tabItem { Label("Label", systemImage: "clock") }
            Text("Third").tabItem { Text("Text") }
            Text("Fourth").tabItem { Image(systemName: "star") }
        }
        .frame(height: 874)
    }
}
