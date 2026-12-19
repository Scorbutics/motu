// swift-tools-version:6.0
// The lagoon host on LINUX: the same islands as motu/ios (the same generated registry, the app's own
// SettleKit sources), drawn by OpenSwiftUI instead of the iOS Simulator. Nothing of the app is copied:
// Sources/SettleKit and the registry are links to the app's sources and to motu/ios/Generated.
//
// Built by run-renderer.sh, which sets the engine's build settings (swift/linux-renderer/engine-env.sh).
import PackageDescription

let package = Package(
    name: "SettleLagoonLinux",
    dependencies: [
        .package(path: "../../../../swift/linux-renderer"),
        .package(path: "../.."),
    ],
    targets: [
        // The app's views, as the app builds them: `import SwiftUI` is OpenSwiftUI here.
        .target(
            name: "SettleKit",
            dependencies: [
                .product(name: "SettleLedger", package: "ios-hello"),
                .product(name: "SwiftUI", package: "linux-renderer"),
                .product(name: "Combine", package: "linux-renderer"),
                .product(name: "Observation", package: "linux-renderer"),
            ],
            resources: [.copy("Resources/sample_group.json")]
        ),
        .executableTarget(
            name: "motu-lagoon-linux",
            dependencies: [
                "SettleKit",
                .product(name: "SettleLedger", package: "ios-hello"),
                .product(name: "SwiftUI", package: "linux-renderer"),
                .product(name: "MotuRenderer", package: "linux-renderer"),
            ],
            path: "Sources/MotuLagoonLinux"
        ),
    ],
    swiftLanguageModes: [.v5]
)
