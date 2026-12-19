// motu's, not the app's: thin views that put sudo sudoku's own views in a state, built from the app's own
// values. A game is what the app's SudokuGame makes of a saved GameRecord (SudokuGame.loadFromRecord, the
// way GameView(record:) and the archive open one); nothing here draws anything the app does not.
import Combine
import SwiftUI
@testable import SudoSudoku

/// The app's BoardView over a game loaded from `record` — or from `play`, the record as the control panel left
/// it, when one has been played — with `selectedCell` selected (SudokuGame.selectCell), on the app's
/// TerminalBackground, padded as GameView places it. The game is made from the inputs each time they change
/// (no state of its own: a board's cells are not controls, nothing is played on it).
struct Board: View {
    private let game: SudokuGame

    init(record: GameRecord, selectedCell: Int? = nil, play: GameRecord? = nil) {
        game = SudokuGame.loaded(from: play ?? record, selectedCell: selectedCell)
    }

    var body: some View {
        ZStack {
            TerminalBackground()
            BoardView(game: game).padding(.horizontal, 10)
        }
    }
}
