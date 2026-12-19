// How a seed reaches the app's own types: the island's inputs arrive as JSON, and the registry decodes
// each by the type the view declares. These types are not Decodable in the app, so the lagoon host (here,
// and motu/linux, which links this file) says how, through each type's own API. Nothing of the app is
// changed.
import SwiftUI
@testable import SudoSudoku

/// An achievement by its raw value: "hello_world", "uptime_10", "rank_sudoer"…
extension Achievement: Decodable {}
