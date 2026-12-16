// swift-tools-version:5.9
// motu's Swift side on LINUX: the lagoon host API of ../ (MotuIsland, MotuRoot, MotuLagoon), with the
// app's SwiftUI views drawn by OpenSwiftUI instead of an iOS Simulator. No Apple hardware involved.
//
//   SwiftUI       `@_exported import OpenSwiftUI`: the app's own `import SwiftUI` sources compile
//                 unchanged against the engine.
//   MotuProtocol  ../Sources/MotuProtocol, linked rather than depended on: ../ pins a swift-syntax the
//                 engine's own dependencies do not allow.
//   MotuRaster    a settled frame as pixels: fills, rounded rects, ellipses, text (HarfBuzz shapes,
//                 FreeType draws, the same font file the engine measured with), a PNG (zlib). Knows
//                 nothing of SwiftUI.
//   MotuLab       the lab's determinism: Swift's random stream fixed, restarted at each island.
//   MotuRenderer  NRP v0 on 127.0.0.1 (a WebSocket on POSIX sockets), each island rendered headless
//                 (OpenSwiftUI's _HeadlessRenderer), every answer recorded for a static lagoon.
//
// The engine: MOTU_OPENSWIFTUI=<a checkout of the fork> builds against that checkout; otherwise the
// fork's linux/text branch. The engine's build reads OPENSWIFTUI_* settings: run-renderer.sh sets them.
import Foundation
import PackageDescription

let engine: Package.Dependency = ProcessInfo.processInfo.environment["MOTU_OPENSWIFTUI"]
    .flatMap { $0.isEmpty ? nil : Package.Dependency.package(path: $0) }
    ?? .package(url: "https://github.com/Scorbutics/OpenSwiftUI.git", branch: "linux/text")

let package = Package(
    name: "MotuLinux",
    products: [
        .library(name: "SwiftUI", targets: ["SwiftUI"]),
        .library(name: "MotuRenderer", targets: ["MotuRenderer"]),
    ],
    dependencies: [engine],
    targets: [
        .target(name: "MotuProtocol"),
        .target(name: "SwiftUI", dependencies: [.product(name: "OpenSwiftUI", package: "OpenSwiftUI")]),
        .systemLibrary(
            name: "CMotuText",
            pkgConfig: "harfbuzz",
            providers: [.apt(["libharfbuzz-dev", "libfreetype-dev", "zlib1g-dev"])]
        ),
        .target(name: "MotuRaster", dependencies: ["CMotuText"]),
        // The lab's determinism: Swift's random stream, fixed (shared with the iOS lab build).
        .target(name: "MotuLab"),
        .target(name: "MotuRenderer", dependencies: [
            "MotuProtocol",
            "MotuRaster",
            "MotuLab",
            "SwiftUI",
            .product(name: "OpenSwiftUI", package: "OpenSwiftUI"),
        ]),
        .testTarget(name: "MotuRasterTests", dependencies: ["MotuRaster"]),
    ]
)
