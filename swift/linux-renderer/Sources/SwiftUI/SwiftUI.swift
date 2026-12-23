// The app's views say `import SwiftUI`. On Linux that module is this one: OpenSwiftUI under SwiftUI's
// name, so the app's own sources build unchanged for the lagoon.
@_exported import OpenSwiftUI
// SwiftUI imports Combine publicly (its interface, the pinned SDK): an app that says only
// `import SwiftUI` writes ObservableObject and @Published. Combine here is the engine's (../MotuCombine, an app's `import Combine` by alias).
@_exported import MotuCombine
// On iOS an app that imports only SwiftUI names UIKit's types (UIColor, UIImage, UIApplication): SwiftUI's
// own Objective-C module re-exports UIKit (its interface: `@_exported import SwiftUI`, a Clang module).
// Here UIKit is the generated stub (../Device/UIKit). LabProbes/Sources/UIKitThroughSwiftUI.swift is the
// oracle's evidence.
@_exported import UIKit
@_exported import CoreTransferable
