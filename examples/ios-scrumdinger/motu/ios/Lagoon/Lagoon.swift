import MotuRenderer
import SwiftUI

// The lagoon host for Scrumdinger: its islands, mounted by name (Generated/Registry.generated.swift), on a
// stage the renderer listens for the lagoon from. Nothing of the app's code is changed or copied.
@main
struct Lagoon: App {
    var body: some Scene {
        MotuLagoon(registry: motuRegistry, roots: motuRoots)
    }
}
