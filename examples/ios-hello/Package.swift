// swift-tools-version:5.9
// Settle for iOS: a shared-expenses app, the SwiftUI sibling of examples/android-hello.
//
//   SettleLedger  the rules (balances, the plan that settles them, money as text). No UI, so its tests
//                 run anywhere Swift runs, Linux included.
//   SettleKit     the app's SwiftUI views. Islands are plain stateless views taking values and closures.
//
// The app target that ships them is App/project.yml (XcodeGen). Nothing here knows motu: the lagoon
// host is motu/ios, and deleting motu/ leaves this package and the app building unchanged.
import PackageDescription

var products: [Product] = [.library(name: "SettleLedger", targets: ["SettleLedger"])]
var targets: [Target] = [
    .target(name: "SettleLedger"),
    .testTarget(name: "SettleLedgerTests", dependencies: ["SettleLedger"]),
]
// SwiftUI exists only on Apple platforms: on Linux the package is the ledger and its tests.
#if !os(Linux)
products.append(.library(name: "SettleKit", targets: ["SettleKit"]))
targets.append(.target(name: "SettleKit", dependencies: ["SettleLedger"], resources: [.copy("Resources/sample_group.json")]))
#endif

let package = Package(
    name: "Settle",
    platforms: [.iOS(.v17), .macOS(.v14)],
    products: products,
    targets: targets
)
