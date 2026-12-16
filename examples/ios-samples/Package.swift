// swift-tools-version:6.0
// The test apps for the iOS engine: OpenSwiftUI-Samples' three samples (./upstream, fetched at a pin by
// upstream.sh), each sample's Sources/ a module, as its own Tuist project builds them. Here with Apple's
// SwiftUI (no `OpenSwiftUI` define), for the iOS Simulator oracle; motu/linux builds the same sources
// against OpenSwiftUI on Linux.
//
//   HelloWorld    a globe image and a greeting
//   Game2048      a 2048 game: tiles, the board, its header and footer
//   TimingCurves  timing curves: a plot, a segmented picker, a slider
import PackageDescription

let samples = ["HelloWorld", "Game2048", "TimingCurves"]

let package = Package(
    name: "Samples",
    platforms: [.iOS(.v18), .macOS(.v15)],
    products: samples.map { .library(name: $0, targets: [$0]) },
    targets: samples.map { .target(name: $0, path: "upstream/Samples/\($0)/Sources") }
)
