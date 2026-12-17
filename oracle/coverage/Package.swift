// swift-tools-version:5.9
// The coverage dashboard's Swift side (oracle role): reads SwiftUI's public interface and Swift
// sources with SwiftSyntax. Never links the engine.
import PackageDescription

let package = Package(
    name: "swiftui-coverage",
    platforms: [.macOS(.v13)],
    dependencies: [.package(url: "https://github.com/swiftlang/swift-syntax.git", "600.0.0"..<"602.0.0")],
    targets: [
        .executableTarget(
            name: "swiftui-coverage",
            dependencies: [
                .product(name: "SwiftSyntax", package: "swift-syntax"),
                .product(name: "SwiftParser", package: "swift-syntax"),
            ]
        ),
    ]
)
