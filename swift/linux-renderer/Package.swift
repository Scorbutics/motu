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
//   MotuSkia      the frame on a Skia surface (CPU raster today; a GPU surface is one constructor
//                 away), through CMotuSkia, a small C face on Skia's C++ API. Skia draws, on
//                 MotuRaster's measured edges (MOTU_SKIA_MODE=draw, the default; native: Skia's own
//                 antialiasing too; exact: MotuRaster's pixels, placed by Skia). Built only
//                 when MOTU_SKIA names an unpacked Skia build (headers at its root, libskia.a under
//                 out/<config>/); then the renderer uses it unless MOTU_RENDER_BACKEND=raster.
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

// Skia, when MOTU_SKIA names a build of it (JetBrains/skia-pack's layout).
let skia: (include: String, lib: String)? = ProcessInfo.processInfo.environment["MOTU_SKIA"]
    .flatMap { $0.isEmpty ? nil : $0 }
    .flatMap { root in
        let out = root + "/out"
        let config = (try? FileManager.default.contentsOfDirectory(atPath: out))?.sorted()
            .first { FileManager.default.fileExists(atPath: "\(out)/\($0)/libskia.a") }
        return config.map { (root, "\(out)/\($0)") }
    }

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
    ],
    cxxLanguageStandard: .cxx20
)

if let skia {
    package.targets.append(contentsOf: [
        .target(
            name: "CMotuSkia",
            cxxSettings: [.unsafeFlags(["-I", skia.include])],
            linkerSettings: [
                .unsafeFlags(["-L", skia.lib]),
                .linkedLibrary("skia"),
                // Skia's FreeType scaler on the system's FreeType, the one MotuRaster's text uses.
                .linkedLibrary("freetype"),
            ]
        ),
        .target(name: "MotuSkia", dependencies: ["CMotuSkia", "MotuRaster"]),
        .testTarget(name: "MotuSkiaTests", dependencies: ["MotuSkia", "MotuRaster"]),
    ])
    package.targets.first { $0.name == "MotuRenderer" }?.dependencies.append("MotuSkia")
}
