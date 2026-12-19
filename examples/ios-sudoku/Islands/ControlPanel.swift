// motu's, not the app's: thin views that put sudo sudoku's own views in a state, built from the app's own
// values. A game is what the app's SudokuGame makes of a saved GameRecord (SudokuGame.loadFromRecord, the
// way GameView(record:) and the archive open one); nothing here draws anything the app does not.
import Combine
import SwiftUI
@testable import SudoSudoku

/// The app's ControlPanelView over a game loaded from `record`, with `selectedCell` selected and pencil mode
/// `noteMode` (SudokuGame.isNoteMode), on the app's TerminalBackground. Its game is its own state, as GameView's
/// is: the app's buttons play on it (inputNumber, undo, redo, clear). `onPlay` reports each position they
/// leave, as the record the app would save of it (SudokuGame.saveCurrentState), so the board can show it.
/// A game is made once per record, selection and mode: other values are another panel (`.id`), so values
/// handed over after the island is mounted are the ones played on.
struct ControlPanel: View {
    let record: GameRecord
    var selectedCell: Int? = nil
    var noteMode: Bool = false
    var onPlay: (GameRecord) -> Void = { _ in }

    init(record: GameRecord, selectedCell: Int? = nil, noteMode: Bool = false, onPlay: @escaping (GameRecord) -> Void = { _ in }) {
        self.record = record
        self.selectedCell = selectedCell
        self.noteMode = noteMode
        self.onPlay = onPlay
    }

    var body: some View {
        Panel(record: record, selectedCell: selectedCell, noteMode: noteMode, onPlay: onPlay)
            .id(Setup(record: record, selectedCell: selectedCell, noteMode: noteMode))
    }

    private struct Setup: Hashable {
        let record: GameRecord
        let selectedCell: Int?
        let noteMode: Bool
    }

    private struct Panel: View {
        let record: GameRecord
        let onPlay: (GameRecord) -> Void
        @StateObject private var game: SudokuGame

        init(record: GameRecord, selectedCell: Int?, noteMode: Bool, onPlay: @escaping (GameRecord) -> Void) {
            self.record = record
            self.onPlay = onPlay
            let game = SudokuGame.loaded(from: record, selectedCell: selectedCell)
            game.isNoteMode = noteMode
            _game = StateObject(wrappedValue: game)
        }

        var body: some View {
            ZStack {
                TerminalBackground()
                ControlPanelView(game: game)
            }
            // @Published sends the new board before it is stored: the record is made of the board it sends.
            .onReceive(game.$board.dropFirst()) { board in onPlay(record.playing(board)) }
        }
    }
}
