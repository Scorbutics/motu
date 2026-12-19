// swift-tools-version:6.0
// sudo sudoku for the iOS oracle: the app's own sources (./upstream, fetched at a pin by upstream.sh) as the
// module its Xcode project builds them into, here with Apple's SwiftUI for the iOS Simulator; motu/linux
// builds the same sources against OpenSwiftUI on Linux. Nothing of the app is changed or copied.
//
//   SudoSudoku     the app's target, minus its @main entry (SudoSudokuApp: a window over ContentView,
//                  which the lagoon mounts itself) and the files only its app bundle uses (asset catalog,
//                  icon, entitlements). Swift 5 mode, as its project builds it.
//   SudokuIslands  motu's: thin views that put the app's views in a state from the app's own values
//                  (a game loaded from a saved record, as the app loads one). Not the app's code.
import PackageDescription

let package = Package(
    name: "SudoSudoku",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: [
        .library(name: "SudoSudoku", targets: ["SudoSudoku"]),
        .library(name: "SudokuIslands", targets: ["SudokuIslands"]),
    ],
    targets: [
        .target(
            name: "SudoSudoku",
            path: "upstream/SudoSudoku",
            exclude: ["SudoSudokuApp.swift", "Assets.xcassets", "AppIcon_V3.png", "SudoSudoku.entitlements"]
        ),
        .target(name: "SudokuIslands", dependencies: ["SudoSudoku"], path: "Islands"),
    ],
    swiftLanguageModes: [.v5]
)
