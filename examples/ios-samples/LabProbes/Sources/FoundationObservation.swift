// The oracle's evidence that on iOS, Foundation brings Observation: this file imports Foundation alone
// and uses @Observable, and the iOS build compiles it. The Linux hosts import Observation into app
// files for that reason (motu/linux/Package.swift, foundationBringsObservation); their check is
// motu/linux/Sources/AppImports/OnlyFoundation.swift. Not built on Linux: the samples there import
// the engine by name.
#if !OpenSwiftUI
import Foundation

@Observable
final class FoundationObservationProbe {
    var count = 0
}
#endif
