// swift-tools-version:6.0
// sudo sudoku's lagoon host on LINUX: the same islands as motu/ios, the app's own sources (links into
// ../../upstream) drawn by OpenSwiftUI instead of the iOS Simulator. `import SwiftUI` is OpenSwiftUI here
// (swift/linux-renderer's SwiftUI), `import Combine` OpenCombine (Sources/Combine), as the engine has them.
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

let package = Package(
    name: "SudokuLagoonLinux",
    dependencies: [
        .package(path: "../../../../swift/linux-renderer"),
        // The engine's Combine on Linux (OpenSwiftUI's Package.swift).
        .package(url: "https://github.com/OpenSwiftUIProject/OpenCombine.git", from: "0.16.0"),
    ],
    targets: [
        .target(
            name: "Combine",
            dependencies: [
                .product(name: "OpenCombine", package: "OpenCombine"),
                .product(name: "OpenCombineFoundation", package: "OpenCombine"),
            ]
        ),
        // The app's module, as its Xcode project builds it (Swift 5 mode).
        .target(
            name: "SudoSudoku",
            dependencies: ["Combine", .product(name: "SwiftUI", package: "linux-renderer")],
            exclude: notCode + (excluded["SudoSudoku"] ?? [])
        ),
        .target(
            name: "SudokuIslands",
            dependencies: ["SudoSudoku", "Combine", .product(name: "SwiftUI", package: "linux-renderer")],
            exclude: excluded["SudokuIslands"] ?? []
        ),
        .executableTarget(
            name: "motu-lagoon-linux",
            dependencies: [
                "SudoSudoku", "SudokuIslands",
                .product(name: "SwiftUI", package: "linux-renderer"),
                .product(name: "MotuRenderer", package: "linux-renderer"),
            ],
            path: "Sources/MotuLagoonLinux"
        ),
    ],
    swiftLanguageModes: [.v5]
)
