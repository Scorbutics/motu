// A model file as apps write it: Foundation alone, and @Observable. On iOS, Foundation brings
// Observation (a file like this compiles there: LabProbes/Sources/FoundationObservation.swift);
// on Linux it does not, so the host imports Observation into every app file, as iOS's Foundation does.
import Foundation

@Observable
final class FoundationOnlyModel {
    var count = 0
    var updated = Date(timeIntervalSinceReferenceDate: 0)
}

/// ListFormatter: Foundation's on iOS (AppleAdditions on Linux, imported as Foundation would bring it).
func joinedNames(_ names: [String]) -> String {
    ListFormatter.localizedString(byJoining: names)
}
