// swift-tools-version:6.0
// sudo sudoku's lagoon host on LINUX: the same islands as motu/ios, the app's own sources (links into
// ../../upstream) drawn by OpenSwiftUI instead of the iOS Simulator. `import SwiftUI` is OpenSwiftUI here
// (swift/linux-renderer's SwiftUI); `import Combine` and `import Observation` are the engine's (its Combine and
// Observation products), as `import SwiftUI` brings them on iOS.
//
// What does not compile against the engine is left out of this build only, by excluded.json: its files
// out of their module, its islands out of the Linux registry (run-renderer.sh). iOS keeps everything.
//
// Built by run-renderer.sh, which sets the engine's build settings (swift/linux-renderer/engine-env.sh).
import PackageDescription

// excluded.json's files, per module: run-renderer.sh writes them here from it (SwiftPM caches what a
// manifest evaluates to, and would not see the file change).
// BEGIN excluded.json
let excluded: [String: [String]] = [
    "SudoSudoku": ["Managers/AchievementManager.swift", "Managers/GameCenterManager.swift", "Managers/HapticManager.swift", "ViewModels/SudokuGame.swift", "Views/ArchiveView.swift", "Views/BoardView.swift", "Views/Components/CellView.swift", "Views/Components/MatrixVictoryOverlay.swift", "Views/Components/SudoersInterstitial.swift", "Views/Components/TerminalCommandComposer.swift", "Views/ContentView.swift", "Views/ControlPanelView.swift", "Views/GameView.swift", "Views/LandingView.swift", "Views/LeaderboardView.swift", "Views/ModeSelectionView.swift", "Views/UserProfileView.swift"],
    "SudokuIslands": ["Game.swift", "GameScreen.swift"],
]
// END excluded.json

// The files the app's Xcode target does not compile into its code, or that only its app bundle uses.
let notCode = ["SudoSudokuApp.swift", "Assets.xcassets", "AppIcon_V3.png", "SudoSudoku.entitlements"]

// On iOS, Foundation brings Observation: an app file importing Foundation alone may use @Observable
// (the oracle compiles one: examples/ios-samples/LabProbes/Sources/FoundationObservation.swift). And it has
// what Linux's Foundation lacks (ListFormatter: the engine's AppleAdditions). So the app's files import both
// implicitly, as they get them from Foundation on iOS.
let foundationBringsObservation: [SwiftSetting] = [.unsafeFlags(["-Xfrontend", "-import-module", "-Xfrontend", "Observation", "-Xfrontend", "-import-module", "-Xfrontend", "AppleAdditions"])]
// `import Combine` is the engine's Combine, whose module is MotuCombine (swift/linux-renderer/Package.swift
// says why).
let combineByAlias: [SwiftSetting] = [.unsafeFlags(["-module-alias", "Combine=MotuCombine"])]

// What the app imports of Apple's frameworks, as the engine has them on Linux.
// (GameKit, CoreHaptics and UIKit: the engine's generated stubs, declarations of iOS's API.)
let engine: [Target.Dependency] = ["SwiftUI", "Combine", "Observation", "AppleAdditions", "GameKit", "CoreHaptics", "UIKit"].map { .product(name: $0, package: "linux-renderer") }

let package = Package(
    name: "SudokuLagoonLinux",
    dependencies: [
        .package(path: "../../../../swift/linux-renderer"),
    ],
    targets: [
        // The app's module, as its Xcode project builds it (Swift 5 mode).
        .target(
            name: "SudoSudoku",
            dependencies: engine,
            exclude: notCode + (excluded["SudoSudoku"] ?? []),
            swiftSettings: foundationBringsObservation + combineByAlias
        ),
        .target(
            name: "SudokuIslands",
            dependencies: ["SudoSudoku"] + engine,
            exclude: excluded["SudokuIslands"] ?? []
        ),
        .executableTarget(
            name: "motu-lagoon-linux",
            dependencies: [
                "SudoSudoku", "SudokuIslands",
                .product(name: "SwiftUI", package: "linux-renderer"),
                .product(name: "MotuRenderer", package: "linux-renderer"),
            ],
            path: "Sources/MotuLagoonLinux",
            // It imports the app targets, whose modules depend on Combine by its alias.
            swiftSettings: combineByAlias
        ),
    ],
    swiftLanguageModes: [.v5]
)
