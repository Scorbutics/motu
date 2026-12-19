// swift-tools-version:6.0
// The samples' lagoon host on LINUX: the same islands as motu/ios (the same generated registry and seed
// decoding), the samples' own sources (links into ../../upstream) drawn by OpenSwiftUI instead of the
// iOS Simulator. The samples are built as they build against OpenSwiftUI upstream: with the
// `OpenSwiftUI` define, importing OpenSwiftUI and OpenObservation.
//
// Built by run-renderer.sh, which sets the engine's build settings (swift/linux-renderer/engine-env.sh).
import Foundation
import PackageDescription

// The engine, as swift/linux-renderer takes it (one package identity for both): MOTU_OPENSWIFTUI, a
// checkout of the fork, or its linux/text branch.
let engine: Package.Dependency = ProcessInfo.processInfo.environment["MOTU_OPENSWIFTUI"]
    .flatMap { $0.isEmpty ? nil : Package.Dependency.package(path: $0) }
    ?? .package(url: "https://github.com/Scorbutics/OpenSwiftUI.git", branch: "linux/text")

let sampleDependencies: [Target.Dependency] = [
    .product(name: "OpenSwiftUI", package: "OpenSwiftUI"),
    .product(name: "OpenObservation", package: "OpenObservation"),
]
// With the lab's probes (../../LabProbes) and its generated API cases (../../ApiCases), built the same way.
let samples = ["HelloWorld", "Game2048", "TimingCurves", "LabProbes", "ApiCases"]

// On iOS, Foundation brings Observation: an app file importing Foundation alone may use @Observable
// (the oracle compiles one: LabProbes/Sources/FoundationObservation.swift). Linux's Foundation does not, so an app's
// files import Observation implicitly, as they do on iOS.
let foundationBringsObservation: [SwiftSetting] = [.unsafeFlags(["-Xfrontend", "-import-module", "-Xfrontend", "Observation"])]

let package = Package(
    name: "SamplesLagoonLinux",
    dependencies: [
        .package(path: "../../../../swift/linux-renderer"),
        engine,
        // The engine's own (its Package.swift): the samples' GameState imports it.
        .package(url: "https://github.com/OpenSwiftUIProject/OpenObservation", branch: "main"),
        // The engine's Combine on Linux (its Package.swift): the objects probe's model is an
        // ObservableObject, as an app's is.
        .package(url: "https://github.com/OpenSwiftUIProject/OpenCombine.git", from: "0.16.0"),
    ],
    targets: samples.map {
        .target(
            name: $0,
            dependencies: sampleDependencies + ($0 == "LabProbes" ? [.product(name: "OpenCombine", package: "OpenCombine")] : []),
            swiftSettings: [.define("OpenSwiftUI")]
        )
    } + [
        // An app's imports as apps write them (no OpenSwiftUI define): what the Linux host gives an app
        // beyond SwiftUI builds, or shows where it does not (docs/proposals/ios-apple-stubs.md).
        .target(name: "AppImports", dependencies: [
            .product(name: "SwiftUI", package: "linux-renderer"),
            .product(name: "Combine", package: "linux-renderer"),
            .product(name: "Observation", package: "linux-renderer"),
        ], swiftSettings: foundationBringsObservation),
        .executableTarget(
            name: "motu-lagoon-linux",
            // AppImports too, so every build of the host checks it.
            dependencies: samples.map { .target(name: $0) } + ["AppImports"] + [
                .product(name: "SwiftUI", package: "linux-renderer"),
                .product(name: "MotuRenderer", package: "linux-renderer"),
            ],
            path: "Sources/MotuLagoonLinux"
        ),
    ],
    swiftLanguageModes: [.v5]
)
