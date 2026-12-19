// motu's, not the app's: thin views that put sudo sudoku's own views in a state, built from the app's own
// values. A game is what the app's SudokuGame makes of a saved GameRecord (SudokuGame.loadFromRecord, the
// way GameView(record:) and the archive open one); nothing here draws anything the app does not.
import Combine
import SwiftUI
@testable import SudoSudoku

/// The app's game screen opened on a saved record: GameView(record:), as the archive opens one.
struct Game: View {
    let record: GameRecord

    var body: some View {
        // GameView makes its game once (a @StateObject): another record is another screen.
        GameView(record: record).id(record)
    }
}
