// An app's `import Observation`. On Linux that module is this one: OpenObservation, the engine's own,
// under Observation's name. The toolchain ships an Observation of its own, but the engine observes
// OpenObservation's registrar: an @Observable made with the toolchain's would draw once and never
// update, and beside SwiftUI's (which brings OpenObservation) `@Observable` would be ambiguous.
// One Observation for the app and the engine, as on iOS.
@_exported import OpenObservation
