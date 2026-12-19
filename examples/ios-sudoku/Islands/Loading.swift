// motu's, not the app's: thin views that put sudo sudoku's own views in a state, built from the app's own
// values. A game is what the app's SudokuGame makes of a saved GameRecord (SudokuGame.loadFromRecord, the
// way GameView(record:) and the archive open one); nothing here draws anything the app does not.
import Combine
import SwiftUI
@testable import SudoSudoku

extension GameRecord {
    /// This record with the player's part of `board` in it, as SudokuGame.saveCurrentState writes it
    /// (notes in order, so a position is always the same record).
    func playing(_ board: [SudokuCell]) -> GameRecord {
        var record = self
        record.playerBoard = board.map { $0.isGiven ? 0 : ($0.value ?? 0) }
        record.playerNotes = board.map { $0.notes.sorted() }
        return record
    }
}

extension SudokuGame {
    /// A game as the app loads a saved one, never saved: with no record id, saveCurrentState saves nothing,
    /// so what is played in the lagoon never reaches the app's storage (which the archive and stats read).
    static func loaded(from record: GameRecord, selectedCell: Int?) -> SudokuGame {
        let game = SudokuGame()
        game.loadFromRecord(record)
        game.currentRecordID = nil
        if let selectedCell { game.selectCell(at: selectedCell) }
        return game
    }
}
