import MotuProtocol
import SwiftUI

/// Reports one of the island's closures being called: its parameter name and the arguments.
public typealias MotuEmit = (_ name: String, _ args: [Any]) -> Void

/// One entry of a generated registry (motu-ios-registry): how to build the app's view from a seed.
public struct MotuIsland {
    public let inputs: [String]
    public let outputs: [String]
    let make: (Seed, @escaping MotuEmit) throws -> AnyView

    public init(inputs: [String], outputs: [String], make: @escaping (Seed, @escaping MotuEmit) throws -> AnyView) {
        self.inputs = inputs
        self.outputs = outputs
        self.make = make
    }
}

/// A region's ROOT (a generated registry's `motuRoots`): the app's own arrangement, its places filled
/// with whatever the renderer placed in them.
public struct MotuRoot {
    public let places: [String]
    let make: (_ place: @escaping (String) -> AnyView) -> AnyView

    public init(places: [String], make: @escaping (_ place: @escaping (String) -> AnyView) -> AnyView) {
        self.places = places
        self.make = make
    }
}
