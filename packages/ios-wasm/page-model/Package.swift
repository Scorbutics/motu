// swift-tools-version:6.0
// What an app's lagoon asks of its page in a browser (../lagoon/engine-worker.js): today, a model's answer. A package apart
// from the renderer's: a module that asks nothing then imports nothing of the page.
import PackageDescription

let package = Package(
    name: "page-model",
    products: [.library(name: "MotuPageModel", targets: ["MotuPageModel"])],
    targets: [.target(name: "CMotuPage"), .target(name: "MotuPageModel", dependencies: ["CMotuPage"])]
)
