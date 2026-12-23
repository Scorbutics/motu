import CMotuSqlite // for the Kotlin
import MotuRenderer
@testable import struct WishApp.WishApp

/// The app this module runs, by the name the lagoon's screen launches (../../../src/screens/screens.ts).
let apps: [String: MotuIsland] = ["WishApp.WishApp": MotuIsland(app: { WishApp() })]

@_expose(wasm, "motu_start")
@_cdecl("motu_start")
public func motuStart() { BrowserLagoon.start(registry: apps) }
