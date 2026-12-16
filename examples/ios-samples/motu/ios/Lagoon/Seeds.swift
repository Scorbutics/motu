// How a seed reaches the samples' own types: the island's inputs arrive as JSON, and the registry
// decodes each by the type the view declares. These types are not Decodable in the samples, so the
// lagoon host (here, and motu/linux, which links this file) says how, through each type's own API.
// Nothing of the samples is changed.
import SwiftUI
@testable import Game2048
@testable import TimingCurves

/// A board as its rows, top to bottom, nil for an empty cell: what `Board(rows:)` takes.
extension Board: Decodable {
    public init(from decoder: Decoder) throws {
        let rows = try [[Int?]](from: decoder)
        guard rows.count == Board.size, rows.allSatisfy({ $0.count == Board.size }),
              rows.joined().allSatisfy({ $0.map { $0 >= 2 && $0.nonzeroBitCount == 1 } ?? true }) else {
            throw DecodingError.dataCorrupted(.init(
                codingPath: decoder.codingPath,
                debugDescription: "a board is \(Board.size) rows of \(Board.size) cells, each a power of two from 2, or null"
            ))
        }
        self.init(rows: rows)
    }
}

/// An edge by its name: "top", "leading", "bottom", "trailing".
extension Edge: Decodable {
    public init(from decoder: Decoder) throws {
        let name = try String(from: decoder)
        guard let edge = Edge.allCases.first(where: { "\($0)" == name }) else {
            throw DecodingError.dataCorrupted(.init(
                codingPath: decoder.codingPath,
                debugDescription: "an edge is one of \(Edge.allCases.map { "\($0)" }.joined(separator: ", ")), not \(name)"
            ))
        }
        self = edge
    }
}

/// A preset by its raw value: "Linear", "Ease In", "Ease Out", "Ease In-Out".
extension TimingPreset: Decodable {}
