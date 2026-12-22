import MotuRenderer

// The lagoon host: the app's islands, mounted by name (Registry.generated.swift), drawn for the lagoon
// until it asks to shut down.
MotuLagoon(registry: motuRegistry, roots: motuRoots).run()
