import MotuRenderer
import SwiftUI

// The lagoon host: the app's islands, mounted by name (Generated/Registry.generated.swift), on a stage
// the renderer listens for the lagoon from. Nothing of the app's own code is changed or copied here.
@main
struct Lagoon: App {
    var body: some Scene {
        MotuLagoon(registry: motuRegistry, roots: motuRoots)
    }
}
