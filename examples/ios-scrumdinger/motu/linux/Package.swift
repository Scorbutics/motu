// swift-tools-version:6.0
// Scrumdinger's lagoon host on LINUX: the same islands as motu/ios, the app's own modules (links into
// ../../upstream's packages, one target per module the app's packages declare) drawn by OpenSwiftUI instead
// of the iOS Simulator. `import SwiftUI` is OpenSwiftUI here (swift/linux-renderer's SwiftUI).
//
// The app's Configuration module (AppScene, which only its App uses) is not built: no island mounts it.
// What does not compile against the engine is left out of this build only, by excluded.json: its files out
// of their module, its islands out of the Linux registry (run-renderer.sh). iOS keeps everything.
//
// Built by run-renderer.sh, which sets the engine's build settings (swift/linux-renderer/engine-env.sh).
import PackageDescription

// excluded.json's files, per module: run-renderer.sh writes them here from it (SwiftPM caches what a
// manifest evaluates to, and would not see the file change).
// BEGIN excluded.json
let excluded: [String: [String]] = [
    "AudioService": ["AudioService.swift", "EnvironmentValues+AudioService.swift"],
    "SpeechService": ["EnvironmentValues+SpeechService.swift", "Permissions.swift", "SpeechService.swift"],
    "Extensions": ["History+AttendeeString.swift"],
    "Resources": ["Colors/Color+Theme.swift"],
    "Scrum": ["Add+Edit/AddScreen.swift", "Add+Edit/EditScreen.swift", "Detail/DetailScreen.swift", "Detail/Subviews/MeetingInfoSection.swift", "Detail/Subviews/ThemeRow.swift", "History/HistoryScreen.swift", "Meeting/MeetingScreen+View.swift", "Meeting/MeetingScreen.swift", "Meeting/Subviews/MeetingHeaderView.swift", "Meeting/Subviews/MeetingTimerView.swift", "ScrumRoute.swift", "ScrumScreen.swift", "Subviews/ScrumList.swift"],
    "ScrumIslands": ["MeetingHeader.swift", "MeetingInfo.swift", "MeetingRegion.swift", "MeetingTimer.swift", "Screens.swift", "ThemeSwatch.swift"],
]
// END excluded.json

let swiftUI: Target.Dependency = .product(name: "SwiftUI", package: "linux-renderer")
// On iOS, Foundation brings Observation: an app file importing Foundation alone may use @Observable
// (the oracle compiles one: examples/ios-samples/LabProbes/Sources/FoundationObservation.swift). Linux's
// Foundation does not, so the app's files import Observation implicitly, as they do on iOS.
let foundationBringsObservation: [SwiftSetting] = [.unsafeFlags(["-Xfrontend", "-import-module", "-Xfrontend", "Observation"])]

/// What the app imports of Apple's frameworks, as the engine has them on Linux.
let engine: [Target.Dependency] = ["SwiftUI", "Combine", "Observation"].map { .product(name: $0, package: "linux-renderer") }

/// One of the app's modules, as its package declares it (dependencies, resources), less what excluded.json names.
/// Swift 5 mode on Linux for all of them (the app's packages are tools 6.0, Swift 6 mode, on iOS): built in Swift 6
/// mode, a view's initializer is main-actor isolated and the registry's nonisolated code may not call it here.
/// The language mode changes diagnostics, not what is drawn.
func module(_ name: String, _ dependencies: [Target.Dependency], resources: [Resource]? = nil, mode: SwiftLanguageMode = .v5) -> Target {
    .target(
        name: name, dependencies: dependencies + engine, exclude: excluded[name] ?? [], resources: resources,
        swiftSettings: [.swiftLanguageMode(mode)] + foundationBringsObservation
    )
}

let package = Package(
    name: "ScrumdingerLagoonLinux",
    defaultLocalization: "en",
    dependencies: [
        .package(path: "../../../../swift/linux-renderer"),
    ],
    targets: [
        // upstream/Models
        module("Protocols", []),
        module("Enumerations", ["Protocols"]),
        module("Models", ["Enumerations"]),
        module("Extensions", ["Models"]),
        // upstream/ViewComponents
        module("ViewComponents", []),
        // upstream/Services
        module("AudioService", [], resources: [.process("Resources")]),
        module("FileService", []),
        module("SpeechService", []),
        // upstream/Library
        module("Resources", ["Enumerations", "Extensions", "Models", "Protocols", "ViewComponents"], resources: [.process("Media.xcassets")]),
        module("Scrum", [
            "Resources", "Enumerations", "Extensions", "Models", "Protocols",
            "AudioService", "FileService", "SpeechService", "ViewComponents",
        ]),
        // motu's
        module("ScrumIslands", ["Scrum", "Enumerations", "Extensions", "Models", "Protocols", "FileService", "Resources"], mode: .v5),
        .executableTarget(
            name: "motu-lagoon-linux",
            dependencies: [
                "Scrum", "ScrumIslands", "Enumerations", "Extensions", "Models", "Protocols", "FileService",
                "Resources", "ViewComponents",
                swiftUI,
                .product(name: "MotuRenderer", package: "linux-renderer"),
            ],
            path: "Sources/MotuLagoonLinux",
            swiftSettings: [.swiftLanguageMode(.v5)]
        ),
    ]
)
