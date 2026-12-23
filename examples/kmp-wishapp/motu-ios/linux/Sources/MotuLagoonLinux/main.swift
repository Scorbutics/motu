import MotuRenderer
import WishAppStates

// The lagoon host: the app's islands, mounted by name (Registry.generated.swift), drawn for the lagoon
// until it asks to shut down.
var registry = motuRegistry
registry["WishApp.WishApp"]?.states = wishAppStates
MotuLagoon(registry: registry, roots: motuRoots).run()
