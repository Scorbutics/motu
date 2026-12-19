// The app's views say `import SwiftUI`. On Linux that module is this one: OpenSwiftUI under SwiftUI's
// name, so the app's own sources build unchanged for the lagoon.
@_exported import OpenSwiftUI
// SwiftUI imports Combine publicly (its interface, the pinned SDK): an app that says only
// `import SwiftUI` writes ObservableObject and @Published. Combine here is the engine's (../Combine).
@_exported import Combine
