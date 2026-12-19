import MotuRenderer

// The lagoon host: the app's islands, mounted by name (Registry.generated.swift, the iOS host's own),
// rendered for the lagoon until it asks to shut down.
MotuLagoon(registry: motuRegistry, roots: motuRoots).run()
