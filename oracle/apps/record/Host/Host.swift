// Only here because a UI test target needs an app of its own; the test drives the recorded app instead.
import SwiftUI

@main
struct ShotsHost: App {
    var body: some Scene { WindowGroup { Text("App recorder host") } }
}
