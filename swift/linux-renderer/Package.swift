// swift-tools-version:5.9
// motu's Swift side on LINUX: the lagoon host API of ../ (MotuIsland, MotuRoot, MotuLagoon), with the
// app's SwiftUI views drawn by OpenSwiftUI instead of an iOS Simulator. No Apple hardware involved.
//
//   SwiftUI       `@_exported import OpenSwiftUI`: the app's own `import SwiftUI` sources compile
//                 unchanged against the engine. It brings Combine too, as SwiftUI's public import does,
//                 and holds UIViewRepresentable over the generated UIKit (UIKitHosting.swift).
//   Combine       the Apple framework the most app views import after SwiftUI (docs/proposals/
//                 ios-apple-stubs.md): the engine's own OpenCombine, so an app's ObservableObject is the
//                 one the engine observes. Its module is MotuCombine, and an app target says
//                 `-module-alias Combine=MotuCombine`: a module named Combine in the build would turn off
//                 OpenCombine's own `#if !canImport(Combine)` parts (its Foundation publishers and
//                 schedulers) whenever it is found from an earlier build, and leave them on otherwise.
//   Observation   the same for Observation: the engine's OpenObservation under Observation's name (the
//                 toolchain's own is another module, which the engine does not observe), so an app's
//                 @Observable and the @Observable SwiftUI brings are one.
//   AppleStubs    what every generated Apple stub stands on (Sources/Device/AppleStubs): the answers a
//                 stub gives when nothing more is known.
//   <Framework>   the Apple frameworks beside SwiftUI an app imports (UIKit, GameKit…), one module each,
//                 named as the framework: generated from the pinned SDK's interface by
//                 oracle/stubs/generate.mjs, which lists them below.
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
import CompilerPluginSupport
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

// The generated Apple stubs (oracle/stubs/generate.mjs): each a module and a product, named as the
// framework. The list between the markers is the generator's (SwiftPM caches a manifest by its text:
// a list read from a file would not be seen to change).
struct Stubbed { var name: String; var dependencies: [String] }
let stubbed: [Stubbed] = [
// BEGIN generated stubs
    Stubbed(name: "ActivityKit", dependencies: []),
    Stubbed(name: "AdSupport", dependencies: []),
    Stubbed(name: "AppIntents", dependencies: ["CoreLocation", "CoreSpotlight", "UIKit", "UniformTypeIdentifiers", "SwiftUI"]),
    Stubbed(name: "AppTrackingTransparency", dependencies: []),
    Stubbed(name: "ARKit", dependencies: ["AVFoundation", "CoreLocation", "CoreMedia", "CoreVideo", "Metal", "SceneKit", "SpriteKit", "UIKit"]),
    Stubbed(name: "AudioToolbox", dependencies: ["CoreAudioTypes"]),
    Stubbed(name: "AuthenticationServices", dependencies: ["LocalAuthentication", "UIKit", "SwiftUI"]),
    Stubbed(name: "AVFAudio", dependencies: ["CoreAudioTypes"]),
    Stubbed(name: "AVFoundation", dependencies: ["AudioToolbox", "AVFAudio", "CoreAudioTypes", "CoreImage", "CoreMedia", "ImageIO", "QuartzCore", "UniformTypeIdentifiers"]),
    Stubbed(name: "AVKit", dependencies: ["AVFoundation", "TipKit", "UIKit", "SwiftUI"]),
    Stubbed(name: "BackgroundTasks", dependencies: []),
    Stubbed(name: "CarPlay", dependencies: ["MapKit", "UIKit"]),
    Stubbed(name: "Charts", dependencies: ["SwiftUI"]),
    Stubbed(name: "CloudKit", dependencies: ["CoreLocation"]),
    Stubbed(name: "Contacts", dependencies: []),
    Stubbed(name: "ContactsUI", dependencies: ["AppIntents", "Contacts", "TipKit", "UIKit", "SwiftUI"]),
    Stubbed(name: "CoreAudioTypes", dependencies: []),
    Stubbed(name: "CoreBluetooth", dependencies: []),
    Stubbed(name: "CoreHaptics", dependencies: []),
    Stubbed(name: "CoreImage", dependencies: ["CoreVideo", "ImageIO", "Metal", "UIKit"]),
    Stubbed(name: "CoreLocation", dependencies: []),
    Stubbed(name: "CoreLocationUI", dependencies: ["CoreLocation", "UIKit", "SwiftUI"]),
    Stubbed(name: "CoreMedia", dependencies: ["CoreAudioTypes", "CoreVideo"]),
    Stubbed(name: "CoreML", dependencies: ["CoreVideo", "ImageIO"]),
    Stubbed(name: "CoreMotion", dependencies: []),
    Stubbed(name: "CoreNFC", dependencies: ["UIKit"]),
    Stubbed(name: "CoreSpotlight", dependencies: ["UniformTypeIdentifiers"]),
    Stubbed(name: "CoreTelephony", dependencies: []),
    Stubbed(name: "CoreVideo", dependencies: []),
    Stubbed(name: "DeviceActivity", dependencies: ["FamilyControls", "ManagedSettings", "SwiftUI"]),
    Stubbed(name: "DeviceCheck", dependencies: []),
    Stubbed(name: "EventKit", dependencies: ["CoreLocation"]),
    Stubbed(name: "EventKitUI", dependencies: ["EventKit", "UIKit"]),
    Stubbed(name: "FamilyControls", dependencies: ["ManagedSettings", "UIKit", "SwiftUI"]),
    Stubbed(name: "GameController", dependencies: ["UIKit"]),
    Stubbed(name: "GameKit", dependencies: ["UIKit"]),
    Stubbed(name: "HealthKit", dependencies: ["CoreLocation"]),
    Stubbed(name: "ImageIO", dependencies: []),
    Stubbed(name: "Intents", dependencies: ["TipKit", "UserNotifications"]),
    Stubbed(name: "JavaScriptCore", dependencies: []),
    Stubbed(name: "LinkPresentation", dependencies: ["UIKit", "Vision"]),
    Stubbed(name: "LocalAuthentication", dependencies: []),
    Stubbed(name: "ManagedSettings", dependencies: []),
    Stubbed(name: "MapKit", dependencies: ["CoreLocation", "UIKit", "UniformTypeIdentifiers", "SwiftUI"]),
    Stubbed(name: "MediaPlayer", dependencies: ["AVFoundation", "UIKit"]),
    Stubbed(name: "MessageUI", dependencies: ["UIKit", "UniformTypeIdentifiers"]),
    Stubbed(name: "Metal", dependencies: []),
    Stubbed(name: "MetalKit", dependencies: ["CoreVideo", "Metal", "UIKit"]),
    Stubbed(name: "MetricKit", dependencies: []),
    Stubbed(name: "MultipeerConnectivity", dependencies: []),
    Stubbed(name: "MusicKit", dependencies: ["SwiftUI"]),
    Stubbed(name: "NaturalLanguage", dependencies: []),
    Stubbed(name: "Network", dependencies: []),
    Stubbed(name: "NetworkExtension", dependencies: ["Network"]),
    Stubbed(name: "PassKit", dependencies: ["Contacts", "LocalAuthentication", "UIKit", "SwiftUI"]),
    Stubbed(name: "PDFKit", dependencies: ["UIKit"]),
    Stubbed(name: "PencilKit", dependencies: ["MetalKit", "UIKit", "SwiftUI"]),
    Stubbed(name: "Photos", dependencies: ["AVFoundation", "CoreImage", "CoreLocation", "ImageIO", "UIKit", "UniformTypeIdentifiers"]),
    Stubbed(name: "PhotosUI", dependencies: ["Photos", "UIKit", "UniformTypeIdentifiers", "SwiftUI"]),
    Stubbed(name: "QuartzCore", dependencies: ["Metal"]),
    Stubbed(name: "QuickLook", dependencies: ["UIKit", "SwiftUI"]),
    Stubbed(name: "SafariServices", dependencies: ["UIKit"]),
    Stubbed(name: "SceneKit", dependencies: ["AVFAudio", "Metal", "QuartzCore", "SpriteKit", "UIKit", "SwiftUI"]),
    Stubbed(name: "ShazamKit", dependencies: ["AVFAudio", "MusicKit"]),
    Stubbed(name: "SoundAnalysis", dependencies: ["AVFAudio", "CoreMedia", "CoreML"]),
    Stubbed(name: "Speech", dependencies: ["AVFAudio"]),
    Stubbed(name: "SpriteKit", dependencies: ["UIKit", "SwiftUI"]),
    Stubbed(name: "StoreKit", dependencies: ["UIKit", "SwiftUI"]),
    Stubbed(name: "TipKit", dependencies: ["SwiftUI"]),
    Stubbed(name: "Translation", dependencies: ["SwiftUI"]),
    Stubbed(name: "UIKit", dependencies: ["QuartzCore", "UserNotifications"]),
    Stubbed(name: "UniformTypeIdentifiers", dependencies: []),
    Stubbed(name: "UserNotifications", dependencies: []),
    Stubbed(name: "Vision", dependencies: ["AVFoundation", "CoreImage", "CoreMedia", "CoreML", "CoreVideo", "ImageIO"]),
    Stubbed(name: "WeatherKit", dependencies: ["CoreLocation", "Network"]),
    Stubbed(name: "WebKit", dependencies: ["Network", "UIKit"]),
    Stubbed(name: "WidgetKit", dependencies: ["ActivityKit", "AppIntents", "Intents", "SwiftUI"]),
// END generated stubs
]

// MOTU_WASM=1: the browser's renderer (packages/ios-wasm). MotuRenderer is then the registry's
// API and Browser/, the module a page calls: no socket, no raster, no threads, which WASI does not have.
let wasm = ProcessInfo.processInfo.environment["MOTU_WASM"] == "1"

let package = Package(
    name: "MotuLinux",
    products: [
        .library(name: "SwiftUI", targets: ["SwiftUI"]),
        .library(name: "Combine", targets: ["MotuCombine"]),
        .library(name: "Dispatch", targets: ["MotuDispatch"]),
        .library(name: "Observation", targets: ["Observation"]),
        .library(name: "MotuOS", targets: ["MotuOS"]),
        .library(name: "MotuOSLog", targets: ["MotuOS", "MotuOSLog"]),
        .library(name: "MotuRenderer", targets: ["MotuRenderer"]),
    ],
    // OpenCombine at the engine's own requirement (its Package.swift): one Combine for both.
    dependencies: [
        engine,
        .package(url: "https://github.com/OpenSwiftUIProject/OpenCombine.git", from: "0.16.0"),
        .package(url: "https://github.com/OpenSwiftUIProject/OpenObservation", branch: "main"),
        // The engine's CoreGraphics, at its own requirement.
        .package(url: "https://github.com/OpenSwiftUIProject/OpenCoreGraphics", branch: "main"),
        // SwiftData's @Model (Sources/Device/SwiftDataMacros), at the engine's own swift-syntax.
        .package(url: "https://github.com/swiftlang/swift-syntax", "603.0.0"..<"604.0.0"),
    ],
    targets: [
        .target(name: "MotuProtocol"),
        .target(name: "MotuDispatch", dependencies: ["MotuCombine"]),
        // (AppleAdditions for key-value observing; for a page it is AppleAdditions that needs Combine, for its queues.)
        .target(name: "MotuCombine", dependencies: (wasm ? [] : ["AppleAdditions"]) + [
            .product(name: "OpenCombine", package: "OpenCombine"),
            // Neither builds for WASI: it has no Dispatch and no run loop.
            .product(name: "OpenCombineFoundation", package: "OpenCombine", condition: .when(platforms: [.linux, .macOS])),
            .product(name: "OpenCombineDispatch", package: "OpenCombine", condition: .when(platforms: [.linux, .macOS])),
        ]),
        // `os` and `OSLog`, by alias (`-module-alias os=MotuOS`, `OSLog=MotuOSLog`), as Combine is: a module named os would
        // turn on the engine's own `#if canImport(os)` parts.
        .target(name: "MotuOS", path: "Sources/Device/MotuOS"),
        .target(name: "MotuOSLog", dependencies: ["MotuOS"], path: "Sources/Device/MotuOSLog"),
        .target(name: "Observation", dependencies: [.product(name: "OpenObservation", package: "OpenObservation")]),
        // With UIKit (the generated stub): UIViewRepresentable and UIViewControllerRepresentable, as
        // SwiftUI declares them (Sources/SwiftUI/UIKitHosting.swift).
        .target(name: "CMotuInit"),
        .target(name: "SwiftUI", dependencies: ["CMotuInit", "MotuCombine", "Observation", "UIKit", "MotuQuartzCore", "MotuCoreText", "UniformTypeIdentifiers", "AppleAdditions", "AppleStubs", .product(name: "OpenSwiftUI", package: "OpenSwiftUI")]),
        .systemLibrary(
            name: "CMotuText",
            pkgConfig: "harfbuzz",
            providers: [.apt(["libharfbuzz-dev", "libfreetype-dev", "zlib1g-dev"])]
        ),
        .systemLibrary(name: "CMotuZ", providers: [.apt(["zlib1g-dev"])]),
        // Optimized in a debug build too: it computes every edge's coverage pixel by pixel, and unoptimized
        // that is most of an app's launch.
        .target(name: "MotuRaster", dependencies: ["CMotuText"], swiftSettings: [.unsafeFlags(["-O"], .when(configuration: .debug))]),
        // The lab's determinism: Swift's random stream, fixed (shared with the iOS lab build).
        .target(name: "MotuLab"),
        wasm ? .target(name: "MotuRenderer", dependencies: [
            "MotuProtocol",
            "AppleAdditions",
            "AppleStubs",
            "SwiftUI",
            "UIKit",
            .product(name: "OpenSwiftUI", package: "OpenSwiftUI"),
        ], sources: ["MotuIsland.swift", "Device.swift", "Keyboard.swift", "Log.swift", "Phone.swift", "Semantics.swift", "Browser"], linkerSettings:
            ["signal", "mman", "process-clocks", "getpid"].map { .linkedLibrary("wasi-emulated-\($0)") } + [
                // A WASI reactor: the page calls its exports, nothing runs at start. The stack: 8 MB. The linker's
                // own 64 kB is overrun by a nested layout, over the app's data. First in memory, so an overrun
                // stops there. The table: what a second module calls back (packages/ios-kmp's Kotlin). Foundation is linked statically: where AppleAdditions has a
                // function by one of its symbols (Files.swift), the first, ours, is the one.
                .unsafeFlags(["-Xclang-linker", "-mexec-model=reactor", "-Xlinker", "--strip-debug", "-Xlinker", "--export-table", "-Xlinker", "--allow-multiple-definition",
                              "-Xlinker", "-z", "-Xlinker", "stack-size=8388608", "-Xlinker", "--stack-first", "-Xlinker", "--global-base=8388608"]),
            ]) : .target(name: "MotuRenderer", dependencies: [
            "MotuProtocol",
            "MotuRaster",
            "MotuLab",
            "AppleAdditions",
            "AppleStubs",
            "SwiftUI",
            "UIKit",
            .product(name: "OpenSwiftUI", package: "OpenSwiftUI"),
        ], exclude: ["Browser"]),
        .testTarget(name: "MotuRasterTests", dependencies: ["MotuRaster"]),
    ],
    cxxLanguageStandard: .cxx20
)

package.targets.append(.target(name: "AppleStubs", path: "Sources/Device/AppleStubs"))
// What iOS's Foundation has and Linux's does not (ListFormatter…), done for real: app files import it
// implicitly, as they get it from Foundation on iOS (the hosts' `-import-module AppleAdditions`).
// (With MotuCombine for a page: the queues its timers and operations run on.)
package.targets.append(.target(name: "AppleAdditions", dependencies: ["MotuRegion"] + (wasm ? ["MotuCombine"] : []), path: "Sources/Device/AppleAdditions"))
// The device's region, in place of Foundation's answers. Apart: a module that defines a symbol and calls it stops the
// compiler's optimizer (Swift 6.3.3, for WebAssembly).
package.targets.append(.target(name: "MotuRegion", path: "Sources/Device/MotuRegion"))
package.products.append(.library(name: "AppleAdditions", targets: ["AppleAdditions"]))
// CoreGraphics by another name, as QuartzCore below: the engine's, and what else apps name of it.
package.targets.append(.target(name: "MotuCoreGraphics", dependencies: ["AppleAdditions", "CMotuInit", .product(name: "OpenCoreGraphicsShims", package: "OpenCoreGraphics")], path: "Sources/Device/CoreGraphics"))
package.products.append(.library(name: "MotuCoreGraphics", targets: ["MotuCoreGraphics"]))
// CoreText too: the engine asks `canImport(CoreText)`.
package.targets.append(.target(name: "MotuCoreText", dependencies: ["AppleAdditions", "MotuCoreGraphics"], path: "Sources/Device/CoreText"))
package.products.append(.library(name: "MotuCoreText", targets: ["MotuCoreText"]))
// simd by another name too: Apple's is a C module other packages ask for (`canImport(simd)`).
package.targets.append(.target(name: "MotuSimd", path: "Sources/Device/simd"))
package.products.append(.library(name: "MotuSimd", targets: ["MotuSimd"]))
// CommonCrypto too: the engine and swift-crypto ask `canImport(CommonCrypto)`.
package.targets.append(.target(name: "MotuCommonCrypto", path: "Sources/Device/CommonCrypto"))
package.products.append(.library(name: "MotuCommonCrypto", targets: ["MotuCommonCrypto"]))
// Accessibility on its own, whose names SwiftUI brings: the engine asks `canImport(Accessibility)`.
package.targets.append(.target(name: "MotuAccessibility", dependencies: ["SwiftUI"], path: "Sources/Device/Accessibility"))
package.products.append(.library(name: "MotuAccessibility", targets: ["MotuAccessibility"]))
// WatchConnectivity (no watch), by hand; SQLite, the system's own library.
package.targets.append(.target(name: "WatchConnectivity", dependencies: ["AppleAdditions"], path: "Sources/Device/WatchConnectivity"))
package.products.append(.library(name: "WatchConnectivity", targets: ["WatchConnectivity"]))
package.targets.append(.systemLibrary(name: "CMotuSQLite", providers: [.apt(["libsqlite3-dev"])]))
package.targets.append(.target(name: "SQLite3", dependencies: ["CMotuSQLite"], path: "Sources/Device/SQLite3"))
package.products.append(.library(name: "SQLite3", targets: ["SQLite3"]))
// zlib, by its own name: iOS's SDK has the module, and Linux's library is the same one.
package.targets.append(.target(name: "zlib", dependencies: ["CMotuZ"], path: "Sources/Device/zlib"))
package.products.append(.library(name: "zlib", targets: ["zlib"]))
// The small system frameworks apps and their packages reach, by hand (each says what it answers).
for (name, dependencies) in [("CFNetwork", ["AppleAdditions"]), ("MachO", ["AppleAdditions"]), ("notify", []), ("QuickLookThumbnailing", ["AppleAdditions", "MotuCoreGraphics", "UIKit"]), ("CoreAudio", ["CoreAudioTypes"]), ("CoreServices", ["AppleAdditions", "UniformTypeIdentifiers"]), ("MobileCoreServices", ["CoreServices"]), ("SystemConfiguration", ["AppleAdditions", "AppleStubs"]), ("Accelerate", []), ("CoreTransferable", ["AppleAdditions", "UniformTypeIdentifiers"]), ("VisionKit", ["AppleAdditions", "UIKit", "Vision"]), ("NotificationCenter", ["AppleAdditions", "UIKit", "UserNotifications"])] as [(String, [String])] {
    package.targets.append(.target(name: name, dependencies: dependencies.map { .target(name: $0) }, path: "Sources/Device/\(name)"))
    package.products.append(.library(name: name, targets: [name]))
}
/// QuartzCore and ImageIO by another name, as Combine is: the engine's own `#if canImport(QuartzCore)`
/// would turn on beside a module of that name. An app's import finds them by alias
/// (`-module-alias QuartzCore=MotuQuartzCore`); generate.mjs writes the stubs' own imports so.
func module(_ framework: String) -> String { ["QuartzCore", "ImageIO"].contains(framework) ? "Motu\(framework)" : framework }
for framework in stubbed {
    package.targets.append(.target(
        name: module(framework.name),
        // AppleAdditions: what iOS's Foundation has (Selector, NSUserActivity, NSItemProvider), which the
        // interfaces name. CoreGraphics: most name its types.
        dependencies: ["AppleStubs", "AppleAdditions", "MotuCoreGraphics", "MotuSimd"] + framework.dependencies.map { .target(name: module($0)) },
        path: "Sources/Device/\(framework.name)"
    ))
    package.products.append(.library(name: module(framework.name), targets: [module(framework.name)]))
}
// A picked photo is loaded as a Transferable; SwiftUI re-exports the module.
for name in ["PhotosUI", "SwiftUI"] { package.targets.first { $0.name == name }?.dependencies.append("CoreTransferable") }
// What a framework's hand-written part needs beyond its generated one: an audio session.
for (name, other) in [("CoreHaptics", "AVFAudio"), ("Network", "Security"), ("CloudKit", "UIKit")] { package.targets.first { $0.name == name }?.dependencies.append(.target(name: other)) }
// SwiftData, done for real (kind C: docs/proposals/ios-coredata-swiftdata.md): an in-memory store behind
// SwiftData's API, its @Model a macro of its own, its views' parts (@Query, .modelContainer) over SwiftUI.
package.targets.append(.macro(name: "SwiftDataMacros", dependencies: [
    .product(name: "SwiftSyntaxMacros", package: "swift-syntax"),
    .product(name: "SwiftCompilerPlugin", package: "swift-syntax"),
], path: "Sources/Device/SwiftDataMacros"))
package.targets.append(.target(name: "SwiftData", dependencies: ["AppleAdditions", "SwiftDataMacros", "SwiftUI", "Observation", "AppleStubs"], path: "Sources/Device/SwiftData"))
package.products.append(.library(name: "SwiftData", targets: ["SwiftData"]))
package.targets.append(.testTarget(name: "EverydayTests", dependencies: ["AppleAdditions", "CloudKit", "Compression", "CoreMedia", "HealthKit", "MotuImageIO", "Security", "SQLite3", "SwiftData"]))
package.targets.append(.testTarget(name: "SwiftDataTests", dependencies: ["SwiftData"]))
// The keychain, in memory, and the system's random bytes (Sources/Device/Security).
package.targets.append(.target(name: "Compression", dependencies: ["CMotuZ"], path: "Sources/Device/Compression"))
package.products.append(.library(name: "Compression", targets: ["Compression"]))
package.targets.append(.target(name: "Security", dependencies: ["AppleAdditions"], path: "Sources/Device/Security"))
package.products.append(.library(name: "Security", targets: ["Security"]))
// Core Data, done for real (kind C, the same proposal): an in-memory store behind Core Data's API, the
// app's own model read from its .xcdatamodeld, and @FetchRequest over SwiftUI. The CoreDataModels build
// plugin generates the classes Xcode generates for the model's entities, into the target holding it.
package.targets.append(.target(name: "CoreData", dependencies: ["SwiftUI", "Observation", "MotuCombine", "AppleAdditions"], path: "Sources/Device/CoreData"))
package.products.append(.library(name: "CoreData", targets: ["CoreData"]))
package.targets.append(.executableTarget(name: "motu-coredata-codegen", path: "Sources/Device/CoreDataCodegen"))
package.targets.append(.plugin(name: "CoreDataModels", capability: .buildTool(), dependencies: ["motu-coredata-codegen"]))
package.products.append(.plugin(name: "CoreDataModels", targets: ["CoreDataModels"]))
package.targets.append(.testTarget(name: "CoreDataTests", dependencies: ["CoreData"], resources: [.copy("Trips.xcdatamodeld")], plugins: ["CoreDataModels"]))
// The kind-B stubs as an app uses them (knobs, witnesses, callbacks).
if ["GameKit", "CoreHaptics", "Speech", "UserNotifications"].allSatisfy({ name in stubbed.contains { $0.name == name } }) {
    package.targets.append(.testTarget(name: "AppleStubsTests", dependencies: ["ActivityKit", "AppleStubs", "CoreImage", "GameKit", "Network", "CoreHaptics", "Speech", "UserNotifications", "UIKit", "AVFAudio", "AppleAdditions", "CoreData", "CloudKit", "MotuCoreGraphics", "MotuSimd"]))
}

if let skia {
    // SVG files (an asset catalog's) are drawn when the build has Skia's module for them (fetch-skia.sh unpacks it).
    let skiaDrawsSVG = FileManager.default.fileExists(atPath: skia.lib + "/libsvg.a")
    package.targets.append(contentsOf: [
        .target(
            name: "CMotuSkia",
            cxxSettings: [.unsafeFlags(["-I", skia.include])] + (skiaDrawsSVG ? [.define("MOTU_SKIA_SVG")] : []),
            linkerSettings: [
                .unsafeFlags(["-L", skia.lib]),
            ] + (skiaDrawsSVG ? ["svg", "skshaper", "skresources"].map { .linkedLibrary($0) } : []) + [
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
