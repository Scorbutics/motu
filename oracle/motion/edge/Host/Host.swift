// Only here because a UI test target needs an app of its own; the test drives the lab host instead.
import SwiftUI

@main
struct EdgeHost: App {
    var body: some Scene { WindowGroup { Text("Edge swipe host") } }
}
