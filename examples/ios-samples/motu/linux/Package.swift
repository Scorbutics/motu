// swift-tools-version:6.0
// The samples' lagoon host on LINUX: the same islands as motu/ios (the same generated registry and seed
// decoding), the samples' own sources (links into ../../upstream) drawn by OpenSwiftUI instead of the
// iOS Simulator. The samples are built as they build against OpenSwiftUI upstream: with the
// `OpenSwiftUI` define, importing OpenSwiftUI and OpenObservation.
//
// Built by run-renderer.sh, which sets the engine's build settings (swift/linux-renderer/engine-env.sh).
//
// MOTU_WASM=1: the four apps for a BROWSER (../../../ios-apps, swift/linux-renderer/build-wasm.sh), one WebAssembly
// module that the page of packages/ios-wasm runs. Without the probes (LabProbes, ApiCases): they compare
// engines, and would more than double what a person downloads.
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
let wasm = ProcessInfo.processInfo.environment["MOTU_WASM"] == "1"
let samples = ["HelloWorld", "Game2048", "TimingCurves"] + (wasm ? [] : ["LabProbes", "ApiCases"])

// A target whose sources declare Objective-C names (`@objc(Trip)`), which Swift on Linux cannot compile,
// is compiled from its mirror: ObjCFree/<target>, the same files with those attributes taken out, written
// by run-renderer.sh (swift/linux-renderer/objc-free.mjs). The app's own files are never changed.
func sources(_ target: String) -> String {
    let mirror = "ObjCFree/\(target)"
    let here = URL(fileURLWithPath: #filePath).deletingLastPathComponent()
    return FileManager.default.fileExists(atPath: here.appendingPathComponent(mirror).path) ? mirror : "Sources/\(target)"
}

// On iOS, Foundation brings Observation: an app file importing Foundation alone may use @Observable
// (the oracle compiles one: LabProbes/Sources/FoundationObservation.swift). And it has what Linux's
// Foundation lacks (ListFormatter: AppleAdditions). So an app's files import both implicitly, as they
// get them from Foundation on iOS.
let foundationBringsObservation: [SwiftSetting] = [.unsafeFlags(["-Xfrontend", "-import-module", "-Xfrontend", "Observation", "-Xfrontend", "-import-module", "-Xfrontend", "AppleAdditions"])]
// `import Combine` is the engine's Combine, whose module is MotuCombine (swift/linux-renderer/Package.swift
// says why).
let combineByAlias: [SwiftSetting] = [.unsafeFlags(["-module-alias", "Combine=MotuCombine", "-module-alias", "CoreGraphics=MotuCoreGraphics"])]

// Wiggles (../../upstream-wiggles), a real app: `import SwiftUI` is the engine's SwiftUI, as for the held-out
// apps (their linux/Package.swift), not the samples' `OpenSwiftUI` define. On iOS, Foundation brings Combine
// (`ObservableObject`, `@Published` in a file importing Foundation alone) and Observation: imported implicitly
// here. Swift 5 mode, as the held-out apps on Linux. Its `@main` renamed, so the lagoon host's main is the
// process's (as on iOS: ../../Package.swift); its Info.plist and its font (Sailec, commercial) left out.
let wiggles: Target = .target(
    name: "Wiggles",
    dependencies: ["SwiftUI", "Combine", "Observation", "AppleAdditions"].map { .product(name: $0, package: "linux-renderer") },
    path: sources("Wiggles"),
    // For the page, its catalog is packed beside the module (packages/ios-wasm/stage.mjs).
    exclude: ["Info.plist", "sailec", "Preview Content"] + (wasm ? ["Assets.xcassets"] : []),
    resources: wasm ? nil : [.copy("Assets.xcassets")],
    swiftSettings: [.swiftLanguageMode(.v5)] + foundationBringsObservation + combineByAlias + [
        .unsafeFlags(["-Xfrontend", "-import-module", "-Xfrontend", "MotuCombine"]),
        .unsafeFlags(["-Xfrontend", "-entry-point-function-name", "-Xfrontend", "wiggles_main"]),
        // Testable: the page's host names its App, which is internal (on Linux, run-renderer.sh says it).
    ] + (wasm ? [.unsafeFlags(["-enable-testing"])] : [])
)

// The lagoon host: for the page, a module it calls; on Linux, a process, with what checks it.
let host: [Target] = wasm ? [
    .executableTarget(
        name: "motu-lagoon-wasm",
        dependencies: (samples + ["Wiggles"]).map { .target(name: $0) } + [.product(name: "MotuRenderer", package: "linux-renderer")],
        path: "Sources/MotuLagoonWasm",
        swiftSettings: combineByAlias
    ),
] : [
    // An app's imports as apps write them (no OpenSwiftUI define): what the Linux host gives an app
    // beyond SwiftUI builds, or shows where it does not (docs/proposals/ios-apple-stubs.md).
    .target(name: "AppImports", dependencies: [
        .product(name: "SwiftUI", package: "linux-renderer"),
        .product(name: "Combine", package: "linux-renderer"),
        .product(name: "Observation", package: "linux-renderer"),
        .product(name: "AppleAdditions", package: "linux-renderer"),
    ], swiftSettings: foundationBringsObservation + combineByAlias),
    // The accessors of LabProbes' @NSManaged declarations (CoreDataProbe's ProbeNote), which Core Data
    // supplies at run time on iOS: generated by run-renderer.sh from LabProbes' object files
    // (swift/linux-renderer/managed-accessors.mjs).
    .target(name: "ManagedAccessors", dependencies: [.product(name: "CoreData", package: "linux-renderer")]),
    .executableTarget(
        name: "motu-lagoon-linux",
        // AppImports too, so every build of the host checks it.
        dependencies: (samples + ["Wiggles"]).map { .target(name: $0) } + ["AppImports", "ManagedAccessors"] + [
            .product(name: "SwiftUI", package: "linux-renderer"),
            .product(name: "MotuRenderer", package: "linux-renderer"),
        ],
        path: "Sources/MotuLagoonLinux",
        // It imports the app targets, whose modules depend on Combine by its alias.
        swiftSettings: combineByAlias
    ),
]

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
    targets: [wiggles] + samples.map {
        .target(
            name: $0,
            dependencies: sampleDependencies + ($0 == "LabProbes" ? [
                .product(name: "OpenCombine", package: "OpenCombine"),
                // ListFormatterProbe: ListFormatter, Foundation's on iOS.
                .product(name: "AppleAdditions", package: "linux-renderer"),
                // UIKitProbe: imports SwiftUI and UIKit as an app does.
                .product(name: "SwiftUI", package: "linux-renderer"),
                .product(name: "UIKit", package: "linux-renderer"),
                // DeviceProbe: what the device's services answer, the generated stubs on Linux.
                .product(name: "GameKit", package: "linux-renderer"),
                .product(name: "CoreHaptics", package: "linux-renderer"),
                .product(name: "Speech", package: "linux-renderer"),
                .product(name: "AVFAudio", package: "linux-renderer"),
                // SwiftDataProbe: motu's SwiftData store.
                .product(name: "SwiftData", package: "linux-renderer"),
                // CoreDataProbe: motu's Core Data store (its model's classes: the CoreDataModels plugin).
                .product(name: "CoreData", package: "linux-renderer"),
            ] : []),
            path: sources($0),
            exclude: $0 == "LabProbes" ? ["ProbeModel.xcdatamodeld"] : [],
            // CoreDataProbe's model: the CoreDataModels plugin reads it (its classes, its ProbeModel.momd).
            // AssetColorProbe's colour sets: the catalog's source, which the engine reads (Color(_:bundle:)).
            resources: $0 == "LabProbes" ? [.copy("Probe.xcassets")] : nil,
            swiftSettings: [.define("OpenSwiftUI")],
            plugins: $0 == "LabProbes" ? [.plugin(name: "CoreDataModels", package: "linux-renderer")] : []
        )
    } + host,
    swiftLanguageModes: [.v5]
)
