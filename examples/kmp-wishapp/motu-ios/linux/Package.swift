// swift-tools-version:6.0
// WishApp's iOS app on LINUX, for its lagoon. Three things are the app's own, none copied and none changed:
//   its Kotlin   ../../upstream/shared (commonMain, iosMain), compiled by Kotlin/Native; Generated/ holds the
//                library and the Swift module `shared` written from it (packages/ios-kmp)
//   its SwiftUI  ../../upstream/iosApp/WishApp, compiled as it is, less excluded.json
//   its Swift packages with no UIKit in them, at the app's own pins (deps.sh)
// drawn by OpenSwiftUI (swift/linux-renderer). Standins/ (Outrigger's) is what is left: libraries with no Linux build.
//
// Built by run-renderer.sh, which writes Generated/ and sets the engine's build settings.
//
// MOTU_WASM=1: the same for a BROWSER (../publish.sh). The Kotlin is then a WebAssembly module of its own, which the
// page loads beside this one (packages/ios-kmp, "In a browser"): GeneratedWasm/ holds it, the same Swift module
// `shared`, and SQLite, which it calls here.
import Foundation
import PackageDescription

let wasm = ProcessInfo.processInfo.environment["MOTU_WASM"] == "1"
let here = URL(fileURLWithPath: #filePath).deletingLastPathComponent().path

func engine(_ names: String...) -> [Target.Dependency] { names.map { .product(name: $0, package: "linux-renderer") } }
let foundation: [SwiftSetting] = [.unsafeFlags(["AppleAdditions", "Observation", "MotuCombine"].flatMap { ["-Xfrontend", "-import-module", "-Xfrontend", $0] })]
// The renderer's package has a WebKit and a MessageUI too, and a package graph takes a target's name once. WebAssembly has no Dispatch.
let aliases = ["Combine=MotuCombine", "WebKit=WishAppWebKit", "MessageUI=WishAppMessageUI"] + (wasm ? ["Dispatch=MotuDispatch"] : [])
let combine: [SwiftSetting] = [.unsafeFlags(aliases.flatMap { ["-module-alias", $0] })]
// `nsurl as URL` stays a call, which AppleAdditions answers as iOS does (its Files.swift): Foundation is linked statically
// for the page, and would be copied into the app here.
let bridges: [SwiftSetting] = wasm ? [.unsafeFlags(["-Xllvm", "-sil-inline-never-functions=3URLV0A0E36_unconditionallyBridgeFromObjectiveC"])] : []
let v5: [SwiftSetting] = [.swiftLanguageMode(.v5)]

/// One of the app's Swift packages, at its pin, unchanged.
func appPackage(_ name: String, _ path: String, _ dependencies: [Target.Dependency], resources: [Resource]? = nil) -> Target {
    .target(name: name, dependencies: dependencies, path: "Sources/deps/\(path)", resources: resources, swiftSettings: v5 + combine)
}
func standin(_ name: String, _ dependencies: [Target.Dependency] = [], as target: String? = nil) -> Target {
    .target(name: target ?? name, dependencies: dependencies, path: "Standins/\(name)", swiftSettings: v5 + combine)
}

let kotlin = wasm ? "GeneratedWasm" : "Generated"
// The lagoon host: for the page, a module it calls; on Linux, a process.
let host: [Target] = wasm ? [
    .target(name: "CMotuSqlite", path: "\(kotlin)/CMotuSqlite", exclude: ["sqlite3.c"], cSettings: [.unsafeFlags(["-w"])]),
    .executableTarget(
        name: "motu-lagoon-wasm",
        dependencies: ["WishApp", "WishAppStates", "CMotuSqlite"] + engine("SwiftUI", "MotuRenderer"),
        path: "Sources/MotuLagoonWasm",
        swiftSettings: v5 + combine
    ),
] : [
    .executableTarget(
        name: "motu-lagoon-linux",
        dependencies: ["WishApp", "WishAppStates"] + engine("SwiftUI", "MotuRenderer"),
        path: "Sources/MotuLagoonLinux",
        swiftSettings: v5 + combine
    ),
]

let package = Package(
    name: "WishAppLagoonLinux",
    defaultLocalization: "en",
    dependencies: [.package(path: "../../../../swift/linux-renderer")],
    targets: [
        // The app's Kotlin.
        .systemLibrary(name: "CMotuKmp", path: "\(kotlin)/CMotuKmp"),
        .target(name: "shared", dependencies: ["CMotuKmp"], path: "\(kotlin)/shared", swiftSettings: v5, linkerSettings: wasm ? [] : [
            .unsafeFlags(["-L\(here)/Generated/lib", "-Xlinker", "-rpath", "-Xlinker", "\(here)/Generated/lib"]),
        ]),
        appPackage("KMPNativeCoroutinesCore", "KMP-NativeCoroutines/KMPNativeCoroutinesCore", []),
        appPackage("KMPNativeCoroutinesCombine", "KMP-NativeCoroutines/KMPNativeCoroutinesCombine", ["KMPNativeCoroutinesCore"] + engine("Combine") + (wasm ? engine("Dispatch") : [])),
        appPackage("SwiftUIFlowLayout", "swiftui-flow-layout/Sources/SwiftUIFlowLayout", engine("SwiftUI", "Combine")),
        appPackage("SwiftUISnackbar", "SwiftUISnackbar/Sources/SwiftUISnackbar", engine("SwiftUI", "Combine"), resources: [.copy("Assets.xcassets")]),
        standin("Amplitude"), standin("DeviceKit"),
        standin("SwiftUIIntrospect", engine("SwiftUI", "Combine")),
        standin("MessageUI", engine("UIKit"), as: "WishAppMessageUI"), standin("WebKit", engine("UIKit"), as: "WishAppWebKit"),
        // The states the lagoon can start the app in, for both hosts.
        .target(name: "WishAppStates", dependencies: ["shared", "KMPNativeCoroutinesCore"], path: "Sources/WishAppStates", swiftSettings: v5),
        // The app. App/ is its sources as Linux can compile them (swift/linux-renderer/objc-free.mjs): links to
        // the app's files, `@objc` and `#selector` rewritten in the one that has them. Its `@main` is renamed,
        // so the lagoon host's main is the process's.
        .target(
            name: "WishApp",
            dependencies: [
                "shared", "KMPNativeCoroutinesCore", "KMPNativeCoroutinesCombine", "SwiftUIFlowLayout", "SwiftUISnackbar",
                "Amplitude", "DeviceKit", "SwiftUIIntrospect", "WishAppMessageUI", "WishAppWebKit",
            ] + engine("SwiftUI", "Combine", "Observation", "AppleAdditions", "StoreKit", "UIKit"),
            path: "App",
            // Testable: the page's host names its App, which is internal (on Linux, run-renderer.sh says it).
            swiftSettings: v5 + foundation + combine + bridges + [.unsafeFlags((wasm ? ["-enable-testing"] : []) + ["-Xfrontend", "-entry-point-function-name", "-Xfrontend", "wishapp_main"])]
        ),
    ] + host
)
