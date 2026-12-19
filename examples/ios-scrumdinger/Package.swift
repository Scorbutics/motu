// swift-tools-version:6.0
// Scrumdinger for the iOS oracle: the app is its own local packages (./upstream/Library, Models, Services,
// ViewComponents, fetched at a pin by upstream.sh), built as its Xcode project builds them, here with Apple's
// SwiftUI for the iOS Simulator; motu/linux builds the same sources against OpenSwiftUI on Linux. Nothing
// of the app is changed or copied.
//
//   ScrumIslands  motu's: thin views that mount the app's screens and parts with the values they take, in
//                 the environment the app's own AppScene gives them. Not the app's code.
import PackageDescription

let package = Package(
    name: "ScrumdingerLagoon",
    platforms: [.iOS(.v18), .macOS(.v15)],
    products: [.library(name: "ScrumIslands", targets: ["ScrumIslands"])],
    dependencies: [
        .package(path: "upstream/Library"),
        .package(path: "upstream/Models"),
        .package(path: "upstream/Services"),
    ],
    targets: [
        .target(
            name: "ScrumIslands",
            dependencies: [
                .product(name: "Scrumdinger", package: "Library"),
                .product(name: "Models", package: "Models"),
                .product(name: "Services", package: "Services"),
            ],
            path: "Islands"
        ),
    ],
    swiftLanguageModes: [.v5]
)
