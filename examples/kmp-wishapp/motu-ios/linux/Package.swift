// swift-tools-version:6.0
// WishApp's iOS app on LINUX, for its lagoon. Three things are the app's own, none copied and none changed:
//   its Kotlin   ../../upstream/shared (commonMain, iosMain), compiled by Kotlin/Native; Generated/ holds the
//                library and the Swift module `shared` written from it (packages/ios-kmp)
//   its SwiftUI  ../../upstream/iosApp/WishApp, compiled as it is, less excluded.json
//   its Swift packages with no UIKit in them, at the app's own pins (deps.sh)
// drawn by OpenSwiftUI (swift/linux-renderer). Standins/ is what is left: libraries with no Linux build.
//
// Built by run-renderer.sh, which writes Generated/ and sets the engine's build settings.
import Foundation
import PackageDescription

let here = URL(fileURLWithPath: #filePath).deletingLastPathComponent().path

func engine(_ names: String...) -> [Target.Dependency] { names.map { .product(name: $0, package: "linux-renderer") } }
let foundation: [SwiftSetting] = [.unsafeFlags(["AppleAdditions", "Observation", "MotuCombine"].flatMap { ["-Xfrontend", "-import-module", "-Xfrontend", $0] })]
let combine: [SwiftSetting] = [.unsafeFlags(["-module-alias", "Combine=MotuCombine"])]
let v5: [SwiftSetting] = [.swiftLanguageMode(.v5)]

/// One of the app's Swift packages, at its pin, unchanged.
func appPackage(_ name: String, _ path: String, _ dependencies: [Target.Dependency], resources: [Resource]? = nil) -> Target {
    .target(name: name, dependencies: dependencies, path: "Sources/deps/\(path)", resources: resources, swiftSettings: v5 + combine)
}
func standin(_ name: String, _ dependencies: [Target.Dependency] = []) -> Target {
    .target(name: name, dependencies: dependencies, path: "Standins/\(name)", swiftSettings: v5 + combine)
}

let package = Package(
    name: "WishAppLagoonLinux",
    defaultLocalization: "en",
    dependencies: [.package(path: "../../../../swift/linux-renderer")],
    targets: [
        // The app's Kotlin.
        .systemLibrary(name: "CMotuKmp", path: "Generated/CMotuKmp"),
        .target(name: "shared", dependencies: ["CMotuKmp"], path: "Generated/shared", swiftSettings: v5, linkerSettings: [
            .unsafeFlags(["-L\(here)/Generated/lib", "-Xlinker", "-rpath", "-Xlinker", "\(here)/Generated/lib"]),
        ]),
        appPackage("KMPNativeCoroutinesCore", "KMP-NativeCoroutines/KMPNativeCoroutinesCore", []),
        appPackage("KMPNativeCoroutinesCombine", "KMP-NativeCoroutines/KMPNativeCoroutinesCombine", ["KMPNativeCoroutinesCore"] + engine("Combine")),
        appPackage("SwiftUIFlowLayout", "swiftui-flow-layout/Sources/SwiftUIFlowLayout", engine("SwiftUI", "Combine")),
        appPackage("SwiftUISnackbar", "SwiftUISnackbar/Sources/SwiftUISnackbar", engine("SwiftUI", "Combine"), resources: [.copy("Assets.xcassets")]),
        standin("Amplitude"), standin("DeviceKit"),
        standin("SwiftUIIntrospect", engine("SwiftUI", "Combine")),
        standin("MessageUI", engine("UIKit")), standin("WebKit", engine("UIKit")),
        // The app. App/ is its sources as Linux can compile them (swift/linux-renderer/objc-free.mjs): links to
        // the app's files, `@objc` and `#selector` rewritten in the one that has them. Its `@main` is renamed,
        // so the lagoon host's main is the process's.
        .target(
            name: "WishApp",
            dependencies: [
                "shared", "KMPNativeCoroutinesCore", "KMPNativeCoroutinesCombine", "SwiftUIFlowLayout", "SwiftUISnackbar",
                "Amplitude", "DeviceKit", "SwiftUIIntrospect", "MessageUI", "WebKit",
            ] + engine("SwiftUI", "Combine", "Observation", "AppleAdditions", "StoreKit", "UIKit"),
            path: "App",
            swiftSettings: v5 + foundation + combine + [.unsafeFlags(["-Xfrontend", "-entry-point-function-name", "-Xfrontend", "wishapp_main"])]
        ),
        .executableTarget(
            name: "motu-lagoon-linux",
            dependencies: ["WishApp"] + engine("SwiftUI", "MotuRenderer"),
            path: "Sources/MotuLagoonLinux",
            swiftSettings: v5 + combine
        ),
    ]
)
