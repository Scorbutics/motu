import Game2048
import HelloWorld
import MotuRenderer
import PageApps
@testable import struct Skailer.SkailerApp
import TimingCurves
@testable import struct Wiggles.Wiggles_iOSApp

/// The apps this module runs, by the names the lagoon's screens launch (../../../src/screens/screens.ts).
let apps: [String: MotuIsland] = [
    "Wiggles.Wiggles_iOSApp": MotuIsland(app: { Wiggles_iOSApp() }),
    "Skailer.SkailerApp": MotuIsland(app: { SkailerApp() }),
    "Game2048.Game": MotuIsland(app: { Game() }),
    "TimingCurves.TimingCurves": MotuIsland(app: { TimingCurves() }),
    "HelloWorld.HelloWorld": MotuIsland(app: { HelloWorld() }),
]

@_expose(wasm, "motu_start")
@_cdecl("motu_start")
public func motuStart() { BrowserLagoon.start(registry: MainActor.assumeIsolated { apps.merging(pageApps) { own, _ in own } }) }
