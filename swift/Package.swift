// swift-tools-version:5.9
// motu's Swift side: what renders an iOS app's SwiftUI views for the lagoon.
//
//   MotuProtocol       NRP v0 on the Swift side: JSON values, seeds decoded through Codable, an island's
//                      outputs encoded back. Foundation only, so it is tested on Linux too.
//   MotuRegistryCore   reads the app's Swift sources (SwiftSyntax) and writes the code that mounts each
//                      declared view BY NAME: Swift cannot look a view up by name at runtime.
//   motu-ios-registry  that generator as a command.
//   MotuRenderer       the renderer itself, in the iOS Simulator (UIKit, SwiftUI, Network): mounts a view
//                      from a seed, waits until it is still, answers with the frame and the accessibility
//                      tree, forwards taps, and records every answer for a static lagoon.
import PackageDescription

var products: [Product] = [
    .library(name: "MotuProtocol", targets: ["MotuProtocol"]),
    .executable(name: "motu-ios-registry", targets: ["motu-ios-registry"]),
]
var targets: [Target] = [
    .target(name: "MotuProtocol"),
    .target(name: "MotuRegistryCore", dependencies: [
        .product(name: "SwiftSyntax", package: "swift-syntax"),
        .product(name: "SwiftParser", package: "swift-syntax"),
    ]),
    .executableTarget(name: "motu-ios-registry", dependencies: ["MotuRegistryCore"]),
    .testTarget(name: "MotuProtocolTests", dependencies: ["MotuProtocol"]),
    .testTarget(name: "MotuRegistryCoreTests", dependencies: ["MotuRegistryCore"]),
]
// UIKit exists only on iOS: elsewhere the package is the protocol and the generator.
#if !os(Linux)
products.append(.library(name: "MotuRenderer", targets: ["MotuRenderer"]))
targets.append(.target(name: "MotuRenderer", dependencies: ["MotuProtocol"]))
#endif

let package = Package(
    name: "MotuIOS",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: products,
    dependencies: [.package(url: "https://github.com/swiftlang/swift-syntax.git", "600.0.0"..<"602.0.0")],
    targets: targets
)
