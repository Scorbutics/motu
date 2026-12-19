// swift-tools-version:6.0
// The lagoon host on LINUX: the same islands as motu/ios (the same generated registry, the app's own
// SettleKit sources), drawn by OpenSwiftUI instead of the iOS Simulator. Nothing of the app is copied:
// Sources/SettleKit and the registry are links to the app's sources and to motu/ios/Generated.
//
// Built by run-renderer.sh, which sets the engine's build settings (swift/linux-renderer/engine-env.sh).
import PackageDescription

// On iOS, Foundation brings Observation: an app file importing Foundation alone may use @Observable
// (the oracle compiles one: examples/ios-samples/LabProbes/Sources/FoundationObservation.swift). And it has
// what Linux's Foundation lacks (ListFormatter: the engine's AppleAdditions). So the app's files import both
// implicitly, as they get them from Foundation on iOS.
let foundationBringsObservation: [SwiftSetting] = [.unsafeFlags(["-Xfrontend", "-import-module", "-Xfrontend", "Observation", "-Xfrontend", "-import-module", "-Xfrontend", "AppleAdditions"])]
// `import Combine` is the engine's Combine, whose module is MotuCombine (swift/linux-renderer/Package.swift
// says why).
let combineByAlias: [SwiftSetting] = [.unsafeFlags(["-module-alias", "Combine=MotuCombine"])]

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
                .product(name: "AppleAdditions", package: "linux-renderer"),
            ],
            resources: [.copy("Resources/sample_group.json")],
            swiftSettings: foundationBringsObservation + combineByAlias
        ),
        .executableTarget(
            name: "motu-lagoon-linux",
            dependencies: [
                "SettleKit",
                .product(name: "SettleLedger", package: "ios-hello"),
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
