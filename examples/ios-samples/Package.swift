// swift-tools-version:6.0
// The test apps for the iOS engine: OpenSwiftUI-Samples' three samples (./upstream, fetched at a pin by
// upstream.sh), each sample's Sources/ a module, as its own Tuist project builds them. Here with Apple's
// SwiftUI (no `OpenSwiftUI` define), for the iOS Simulator oracle; motu/linux builds the same sources
// against OpenSwiftUI on Linux.
//
//   HelloWorld    a globe image and a greeting
//   Game2048      a 2048 game: tiles, the board, its header and footer
//   TimingCurves  timing curves: a plot, a segmented picker, a slider
//   Wiggles       a real app (./upstream-wiggles, Apache-2.0): a list of dogs, each pushing its details
//
// And the lab's own probes (./LabProbes, not a sample): views that measure the oracle, such as the SF
// Symbols the samples draw.
import PackageDescription

let samples = ["HelloWorld", "Game2048", "TimingCurves"]

let package = Package(
    name: "Samples",
    platforms: [.iOS(.v18), .macOS(.v15)],
    products: (samples + ["Wiggles"]).map { .library(name: $0, targets: [$0]) } + [.library(name: "LabProbes", targets: ["LabProbes"])]
        + [.library(name: "ApiCases", targets: ["ApiCases"])],
    targets: samples.map { .target(name: $0, path: "upstream/Samples/\($0)/Sources") }
        // AssetColorProbe's colour sets: compiled into the bundle's catalog, as an app's are.
        // CoreDataProbe's model: compiled (ProbeModel.momd) and its classes generated, as an app's are.
        // Wiggles as its own Xcode project builds it, but a library: its `@main` entry point renamed so the
        // lagoon host's own main is the process's; its Info.plist and its font (Sailec, commercial) left out.
        + [.target(name: "Wiggles", path: "upstream-wiggles/Wiggles-iOS", exclude: ["Info.plist", "sailec", "Preview Content"],
                   resources: [.process("Assets.xcassets")],
                   swiftSettings: [.unsafeFlags(["-Xfrontend", "-entry-point-function-name", "-Xfrontend", "wiggles_main"])])]
        + [.target(name: "LabProbes", path: "LabProbes/Sources", resources: [.process("Probe.xcassets"), .process("ProbeModel.xcdatamodeld")])]
        // One case per SwiftUI symbol, generated from its declaration (oracle/coverage/generate.mjs).
        + [.target(name: "ApiCases", path: "ApiCases/Sources", exclude: ["../excluded.json", "../heldout.json", "../cases.json"])]
)
