// swift-tools-version:6.0
// The sample APPS in a browser: Wiggles, 2048, TimingCurves and HelloWorld, their own sources (links into
// ../../upstream*) with OpenSwiftUI, compiled ahead of time to one WebAssembly module that the page of
// packages/ios-wasm runs. The probes (LabProbes, ApiCases) are the Linux host's: they compare engines, and
// would more than double what a person downloads.
//
// Built by build.sh, on the fork's Scripts/build_wasm.sh. MOTU_WASM=1 picks the browser's MotuRenderer
// (swift/linux-renderer/Package.swift).
import Foundation
import PackageDescription

guard let engine = ProcessInfo.processInfo.environment["MOTU_OPENSWIFTUI"], !engine.isEmpty else {
    fatalError("MOTU_OPENSWIFTUI: a checkout of the OpenSwiftUI fork's linux/wasm branch")
}

let samples = ["HelloWorld", "Game2048", "TimingCurves"]

// As ../linux/Package.swift compiles it: `import SwiftUI` is the engine's, Foundation brings Combine and
// Observation, its `@main` is renamed. Testable: the registry reaches its App, which is internal.
let wiggles: Target = .target(
    name: "Wiggles",
    dependencies: ["SwiftUI", "Combine", "Observation", "AppleAdditions"].map { .product(name: $0, package: "linux-renderer") },
    exclude: ["Info.plist", "sailec", "Preview Content", "Assets.xcassets"],
    swiftSettings: [.swiftLanguageMode(.v5), .unsafeFlags([
        "-enable-testing", "-module-alias", "Combine=MotuCombine",
        "-Xfrontend", "-import-module", "-Xfrontend", "Observation",
        "-Xfrontend", "-import-module", "-Xfrontend", "AppleAdditions",
        "-Xfrontend", "-import-module", "-Xfrontend", "MotuCombine",
        "-Xfrontend", "-entry-point-function-name", "-Xfrontend", "wiggles_main",
    ])]
)

let package = Package(
    name: "SamplesLagoonWasm",
    dependencies: [
        .package(path: "../../../../swift/linux-renderer"),
        .package(path: engine),
        .package(url: "https://github.com/OpenSwiftUIProject/OpenObservation", branch: "main"),
    ],
    targets: [wiggles] + samples.map {
        .target(name: $0, dependencies: [
            .product(name: "OpenSwiftUI", package: "OpenSwiftUI"),
            .product(name: "OpenObservation", package: "OpenObservation"),
        ], swiftSettings: [.define("OpenSwiftUI")])
    } + [
        // A WASI reactor: the page calls its exports, nothing runs at start.
        .executableTarget(
            name: "motu-lagoon-wasm",
            dependencies: (samples + ["Wiggles"]).map { .target(name: $0) } + [.product(name: "MotuRenderer", package: "linux-renderer")],
            path: "Sources/MotuLagoonWasm",
            swiftSettings: [.unsafeFlags(["-module-alias", "Combine=MotuCombine"])],
            linkerSettings: ["signal", "mman", "process-clocks", "getpid"].map { .linkedLibrary("wasi-emulated-\($0)") } + [
                // The stack: 8 MB. The linker's own 64 kB is
                // overrun by a nested layout, over the app's data. First in memory, so an overrun stops there.
                .unsafeFlags(["-Xclang-linker", "-mexec-model=reactor", "-Xlinker", "--strip-debug",
                              "-Xlinker", "-z", "-Xlinker", "stack-size=8388608", "-Xlinker", "--stack-first", "-Xlinker", "--global-base=8388608"]),
            ]
        ),
    ],
    swiftLanguageModes: [.v5]
)
